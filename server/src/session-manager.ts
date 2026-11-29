import type { Store } from './db.js';
import type { ActivityLog } from './logger.js';
import type { MessageStore } from './message-store.js';
import type { SecretVault } from './vault.js';
import type { EventBus } from './events.js';
import type { AppConfig } from './config.js';
import type { Free4TalkAdapter, AdapterConnection, AdapterMessage, SessionContext } from './adapters/types.js';
import { createSessionContext } from './adapters/types.js';
import type { SimulatedRoomHub } from './adapters/simulated.js';
import { PersonalityEngine, hashSeed, mulberry32 } from './personality-engine.js';
import { getPersonality } from './personalities.js';
import type {
  AccountRecord,
  AccountStatus,
  ConnectionHealth,
  SessionSnapshot,
} from './types.js';

export interface SessionDeps {
  store: Store;
  vault: SecretVault;
  log: ActivityLog;
  messages: MessageStore;
  adapter: Free4TalkAdapter;
  engine: PersonalityEngine;
  events: EventBus;
  config: AppConfig;
  hub: SimulatedRoomHub;
  getTargetRoom: () => string | null;
}

interface SessionRow {
  session_id: string | null;
  context_id: string | null;
  status: string;
  room_url: string | null;
  started_at: number | null;
  stopped_at: number | null;
  messages_sent: number | null;
  messages_received: number | null;
  last_error: string | null;
  reconnect_attempts: number | null;
}

const REPLY_TICK_MS = 1100;

/**
 * One isolated session per account.
 *
 * Isolation guarantees:
 *  - the adapter receives a private SessionContext (cookie jar + storage) that
 *    is created for this account and never handed to another account;
 *  - credentials are read from the vault by account id only;
 *  - conversation history lives in `this.queue` / the engine call, never in a
 *    shared structure.
 */
export class AccountSession {
  private status: AccountStatus;
  private connection: AdapterConnection | null = null;
  private context: SessionContext | null = null;
  private health: ConnectionHealth = {
    state: 'unknown',
    rttMs: null,
    lastHeartbeatAt: null,
    consecutiveFailures: 0,
  };

  private sessionId: string | null = null;
  private contextId: string | null = null;
  private startedAt: number | null = null;
  private stoppedAt: number | null = null;
  private lastActivityAt: number | null = null;
  private lastError: string | null = null;
  private reconnectAttempts = 0;
  private messagesSent = 0;
  private messagesReceived = 0;

  private heartbeatTimer: NodeJS.Timeout | null = null;
  private replyTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;

  private readonly queue: AdapterMessage[] = [];
  private readonly rng: () => number;
  private generation = 0;
  private disposed = false;
  private tokens: number;
  private tokenUpdatedAt = Date.now();

  constructor(
    private readonly deps: SessionDeps,
    private account: AccountRecord,
  ) {
    this.rng = mulberry32(hashSeed(account.id));
    this.tokens = getPersonality(account.personalityId).behavior.maxMessagesPerMinute;

    const row = deps.store.db
      .prepare('SELECT * FROM sessions WHERE account_id = ?')
      .get(account.id) as SessionRow | undefined;

    this.sessionId = row?.session_id ?? null;
    this.contextId = row?.context_id ?? null;
    this.messagesSent = row?.messages_sent ?? 0;
    this.messagesReceived = row?.messages_received ?? 0;
    this.reconnectAttempts = row?.reconnect_attempts ?? 0;

    // Sessions never auto-resume across restarts: a restart is an explicit stop.
    this.status = account.hasSecret ? 'configured' : 'unconfigured';
    this.startedAt = row?.started_at ?? null;
    this.stoppedAt = Date.now();
    this.lastError = null;
    this.persist();
  }

  get accountId(): string {
    return this.account.id;
  }

  get currentStatus(): AccountStatus {
    return this.status;
  }

  get roomUrl(): string | null {
    return this.connection?.ack.roomUrl ?? this.account.roomUrl;
  }

  setAccount(account: AccountRecord): void {
    this.account = account;
    if (this.status === 'unconfigured' && account.hasSecret) {
      this.status = 'configured';
      this.persist();
      this.emitStatus();
    }
    this.tokens = Math.min(
      this.tokens,
      getPersonality(account.personalityId).behavior.maxMessagesPerMinute,
    );
  }

  snapshot(targetRoomUrl: string | null): SessionSnapshot {
    const roomUrl = this.roomUrl;
    return {
      accountId: this.account.id,
      sessionId: this.sessionId,
      contextId: this.contextId,
      status: this.status,
      roomUrl,
      roomMatchesTarget: Boolean(roomUrl && targetRoomUrl && roomUrl === targetRoomUrl),
      health: { ...this.health },
      messagesSent: this.messagesSent,
      messagesReceived: this.messagesReceived,
      lastActivityAt: this.lastActivityAt,
      lastError: this.lastError,
      startedAt: this.startedAt,
      stoppedAt: this.stoppedAt,
      reconnectAttempts: this.reconnectAttempts,
    };
  }

  async start(options: { manual?: boolean } = {}): Promise<void> {
    if (this.disposed) throw new Error('session is disposed');
    if (this.status === 'connected' || this.status === 'connecting') return;
    if (this.status === 'paused') {
      this.resume();
      return;
    }

    if (!this.account.hasSecret) {
      this.fail('no authorized credentials configured for this account');
      return;
    }

    const target = this.deps.getTargetRoom();
    if (!target) {
      this.fail('no target room configured');
      return;
    }
    if (!this.account.roomUrl) {
      this.fail('account is not assigned to the shared room');
      return;
    }
    if (this.account.roomUrl !== target) {
      this.fail(`account is assigned to ${this.account.roomUrl} but the shared room is ${target}`);
      return;
    }
    const roomUrl = target;

    if (options.manual) this.reconnectAttempts = 0;

    const generation = ++this.generation;
    this.status = 'connecting';
    this.lastError = null;
    this.startedAt = Date.now();
    this.stoppedAt = null;
    this.persist();
    this.emitStatus();

    try {
      if (!this.contextId) this.contextId = `ctx_${this.account.id}_${Date.now().toString(36)}`;
      const context = createSessionContext(this.contextId);
      this.context = context;

      const secret = this.deps.vault.get(this.account.id);
      const connection = await this.deps.adapter.connect({
        accountId: this.account.id,
        label: this.account.label,
        roomUrl,
        secret,
        context,
        isAI: this.account.isAI,
      });

      if (generation !== this.generation || this.disposed) {
        await connection.close();
        return;
      }

      // Confirmation gate: never report connected without an explicit ack.
      if (!connection.ack.confirmed) {
        await connection.close();
        throw new Error(`adapter did not confirm room join (${connection.ack.detail ?? 'no detail'})`);
      }

      this.connection = connection;
      this.sessionId = connection.ack.memberId;
      this.contextId = connection.contextId;
      this.status = 'connected';
      this.health = {
        state: 'healthy',
        rttMs: null,
        lastHeartbeatAt: Date.now(),
        consecutiveFailures: 0,
      };
      this.lastActivityAt = Date.now();

      connection.onMessage((message) => this.onIncoming(message));
      this.startHeartbeat(generation);
      this.startReplyLoop(generation);

      this.deps.log.info(
        'session',
        `connected to ${roomUrl} as ${this.account.label} (context ${this.contextId})`,
        this.account.id,
      );
      this.persist();
      this.emitStatus();

      if (this.account.isAI) {
        const greeting = this.deps.engine.greeting({
          personality: getPersonality(this.account.personalityId),
          language: this.account.language,
          proficiency: this.account.proficiency,
          rng: this.rng,
        });
        await this.send(greeting);
      }
    } catch (error) {
      if (generation !== this.generation) return;
      this.fail(error instanceof Error ? error.message : String(error));
    }
  }

  async stop(reason = 'stopped by operator'): Promise<void> {
    if (this.disposed) return;
    this.generation += 1;
    this.clearTimers();

    const connection = this.connection;
    this.connection = null;
    this.context = null;
    if (connection) {
      try {
        await connection.close();
      } catch (error) {
        this.deps.log.warn(
          'session',
          `error while closing connection: ${error instanceof Error ? error.message : String(error)}`,
          this.account.id,
        );
      }
    }

    this.status = 'stopped';
    this.stoppedAt = Date.now();
    this.health = { state: 'unknown', rttMs: null, lastHeartbeatAt: null, consecutiveFailures: 0 };
    this.queue.length = 0;
    this.deps.log.info('session', `${this.account.label}: ${reason}`, this.account.id);
    this.persist();
    this.emitStatus();
  }

  pause(): void {
    if (this.status !== 'connected') return;
    this.status = 'paused';
    this.stopReplyLoop();
    this.deps.log.info('session', `${this.account.label}: paused (connection kept alive)`, this.account.id);
    this.persist();
    this.emitStatus();
  }

  resume(): void {
    if (this.status !== 'paused') return;
    this.status = 'connected';
    const generation = this.generation;
    this.startReplyLoop(generation);
    this.deps.log.info('session', `${this.account.label}: resumed`, this.account.id);
    this.persist();
    this.emitStatus();
  }

  async recover(): Promise<void> {
    this.deps.log.warn('session', `${this.account.label}: manual recovery requested`, this.account.id);
    await this.stop('recovering');
    this.reconnectAttempts = 0;
    this.lastError = null;
    await this.start({ manual: true });
  }

  /** Run one heartbeat immediately (used by the connection monitor). */
  async checkNow(): Promise<void> {
    if (this.status !== 'connected') return;
    await this.heartbeatTick(this.generation);
  }

  /** Test/ops hook: force the simulated transport to drop this member. */
  async simulateDrop(): Promise<boolean> {
    const connection = this.connection;
    if (!connection) return false;
    const dropped = this.deps.hub.disconnect(connection.ack.roomUrl, connection.ack.memberId);
    if (dropped) {
      this.deps.log.warn('session', `${this.account.label}: simulated transport drop`, this.account.id);
      await this.handleDisconnect('simulated transport drop');
    }
    return dropped;
  }

  dispose(): void {
    this.disposed = true;
    this.generation += 1;
    this.clearTimers();
  }

  // ---------------------------------------------------------------- internals

  private onIncoming(message: AdapterMessage): void {
    if (message.authorId === this.connection?.ack.memberId) return;
    this.messagesReceived += 1;
    this.lastActivityAt = Date.now();
    this.deps.messages.recordAdapterMessage(message, message.accountId);
    this.queue.push(message);
    if (this.queue.length > 40) this.queue.shift();
  }

  private startHeartbeat(generation: number): void {
    this.heartbeatTimer = setInterval(() => {
      void this.heartbeatTick(generation);
    }, this.deps.config.heartbeatIntervalMs);
  }

  private async heartbeatTick(generation: number): Promise<void> {
    const connection = this.connection;
    if (!connection || generation !== this.generation) return;
    try {
      const result = await connection.health();
      if (generation !== this.generation) return;

      if (result.ok) {
        this.health = {
          state: (result.rttMs ?? 0) > 800 ? 'degraded' : 'healthy',
          rttMs: result.rttMs,
          lastHeartbeatAt: Date.now(),
          consecutiveFailures: 0,
        };
        return;
      }

      this.health = {
        ...this.health,
        state: 'down',
        consecutiveFailures: this.health.consecutiveFailures + 1,
      };
      if (this.health.consecutiveFailures >= this.deps.config.heartbeatFailureThreshold) {
        await this.handleDisconnect(result.detail ?? 'heartbeat failed');
      }
    } catch (error) {
      if (generation !== this.generation) return;
      this.health = {
        ...this.health,
        state: 'down',
        consecutiveFailures: this.health.consecutiveFailures + 1,
      };
      if (this.health.consecutiveFailures >= this.deps.config.heartbeatFailureThreshold) {
        await this.handleDisconnect(error instanceof Error ? error.message : String(error));
      }
    }
  }

  private async handleDisconnect(detail: string): Promise<void> {
    if (this.status === 'disconnected' || this.status === 'stopped') return;
    this.generation += 1;
    this.clearTimers();
    const connection = this.connection;
    this.connection = null;
    if (connection) {
      try {
        await connection.close();
      } catch {
        /* already gone */
      }
    }
    this.status = 'disconnected';
    this.lastError = detail;
    this.health = { state: 'down', rttMs: null, lastHeartbeatAt: this.health.lastHeartbeatAt, consecutiveFailures: 0 };
    this.deps.log.error('session', `${this.account.label}: disconnected (${detail})`, this.account.id);
    this.persist();
    this.emitStatus();
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.reconnectAttempts >= this.deps.config.reconnectMaxAttempts) {
      this.lastError = `disconnected; giving up after ${this.reconnectAttempts} attempts`;
      this.status = 'error';
      this.deps.log.error('session', `${this.account.label}: ${this.lastError}`, this.account.id);
      this.persist();
      this.emitStatus();
      return;
    }
    const delay = this.deps.config.reconnectBackoffMs * (this.reconnectAttempts + 1);
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.start();
    }, delay);
  }

  private startReplyLoop(generation: number): void {
    this.stopReplyLoop();
    this.replyTimer = setInterval(() => {
      void this.replyTick(generation);
    }, REPLY_TICK_MS);
  }

  private stopReplyLoop(): void {
    if (this.replyTimer) clearInterval(this.replyTimer);
    this.replyTimer = null;
  }

  private async replyTick(generation: number): Promise<void> {
    if (generation !== this.generation || this.status !== 'connected') return;
    if (!this.account.isAI || this.queue.length === 0) return;

    const personality = getPersonality(this.account.personalityId);
    if (!this.deps.engine.shouldSpeak(personality, this.rng)) return;
    if (!this.takeToken(personality.behavior.maxMessagesPerMinute)) return;

    const incoming = this.queue.shift()!;
    const text = this.deps.engine.reply({
      personality,
      language: this.account.language,
      proficiency: this.account.proficiency,
      incoming: { authorLabel: incoming.authorLabel, content: incoming.content },
      rng: this.rng,
    });
    await this.send(text);
  }

  private takeToken(ratePerMinute: number): boolean {
    const now = Date.now();
    const elapsed = now - this.tokenUpdatedAt;
    this.tokenUpdatedAt = now;
    this.tokens = Math.min(ratePerMinute, this.tokens + (elapsed / 60000) * ratePerMinute);
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }

  private async send(text: string): Promise<void> {
    const connection = this.connection;
    if (!connection || this.status !== 'connected') return;
    try {
      const delivered = await connection.send(text);
      this.messagesSent += 1;
      this.lastActivityAt = Date.now();
      if (delivered) {
        this.deps.messages.record({
          id: delivered.id,
          roomUrl: delivered.roomUrl,
          accountId: this.account.id,
          authorLabel: this.account.label,
          isAI: this.account.isAI,
          content: delivered.content,
        });
      }
      this.persist();
    } catch (error) {
      this.deps.log.warn(
        'session',
        `${this.account.label}: send failed: ${error instanceof Error ? error.message : String(error)}`,
        this.account.id,
      );
      await this.handleDisconnect('send failed');
    }
  }

  private fail(message: string): void {
    this.status = 'error';
    this.lastError = message;
    this.stoppedAt = Date.now();
    this.health = { state: 'down', rttMs: null, lastHeartbeatAt: null, consecutiveFailures: 0 };
    this.deps.log.error('session', `${this.account.label}: ${message}`, this.account.id);
    this.persist();
    this.emitStatus();
  }

  private clearTimers(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.replyTimer) clearInterval(this.replyTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.heartbeatTimer = null;
    this.replyTimer = null;
    this.reconnectTimer = null;
  }

  private persist(): void {
    this.deps.store.db
      .prepare(
        `INSERT INTO sessions
           (account_id, session_id, context_id, status, room_url, started_at, stopped_at,
            messages_sent, messages_received, last_error, reconnect_attempts, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(account_id) DO UPDATE SET
           session_id = excluded.session_id,
           context_id = excluded.context_id,
           status = excluded.status,
           room_url = excluded.room_url,
           started_at = excluded.started_at,
           stopped_at = excluded.stopped_at,
           messages_sent = excluded.messages_sent,
           messages_received = excluded.messages_received,
           last_error = excluded.last_error,
           reconnect_attempts = excluded.reconnect_attempts,
           updated_at = excluded.updated_at`,
      )
      .run(
        this.account.id,
        this.sessionId,
        this.contextId,
        this.status,
        this.roomUrl,
        this.startedAt,
        this.stoppedAt,
        this.messagesSent,
        this.messagesReceived,
        this.lastError,
        this.reconnectAttempts,
        Date.now(),
      );
  }

  private emitStatus(): void {
    const target = this.deps.getTargetRoom();
    this.deps.events.emit('session.status', this.snapshot(target));
  }
}

/** Owns one AccountSession per account and the bulk operations. */
export class SessionManager {
  private readonly sessions = new Map<string, AccountSession>();

  constructor(private readonly deps: SessionDeps) {}

  ensure(account: AccountRecord): AccountSession {
    let session = this.sessions.get(account.id);
    if (!session) {
      session = new AccountSession(this.deps, account);
      this.sessions.set(account.id, session);
    } else {
      session.setAccount(account);
    }
    return session;
  }

  get(accountId: string): AccountSession | undefined {
    return this.sessions.get(accountId);
  }

  list(): AccountSession[] {
    return [...this.sessions.values()];
  }

  /** Remove sessions for deleted accounts and add sessions for new ones. */
  sync(accounts: AccountRecord[]): void {
    const ids = new Set(accounts.map((a) => a.id));
    for (const [id, session] of this.sessions) {
      if (!ids.has(id)) {
        session.dispose();
        this.sessions.delete(id);
      }
    }
    for (const account of accounts) this.ensure(account);
  }

  async startAll(): Promise<{ started: number; failed: number }> {
    let started = 0;
    let failed = 0;
    await Promise.all(
      this.list().map(async (session) => {
        try {
          await session.start();
          if (session.currentStatus === 'connected' || session.currentStatus === 'connecting') started += 1;
          else failed += 1;
        } catch {
          failed += 1;
        }
      }),
    );
    return { started, failed };
  }

  async stopAll(): Promise<number> {
    await Promise.all(this.list().map((session) => session.stop('stop all')));
    return this.list().length;
  }

  pauseAll(): number {
    for (const session of this.list()) session.pause();
    return this.list().length;
  }

  snapshots(targetRoomUrl: string | null): SessionSnapshot[] {
    return this.list().map((session) => session.snapshot(targetRoomUrl));
  }

  disposeAll(): void {
    for (const session of this.list()) session.dispose();
    this.sessions.clear();
  }
}