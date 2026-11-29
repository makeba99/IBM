import { Store } from './db.js';
import { loadConfig, type AppConfig } from './config.js';
import { ActivityLog } from './logger.js';
import { EventBus } from './events.js';
import { MessageStore } from './message-store.js';
import { SecretVault } from './vault.js';
import { AccountService, ValidationError } from './account-service.js';
import { SessionManager } from './session-manager.js';
import { SharedRoomController, normalizeRoomUrl } from './shared-room-controller.js';
import { ConnectionMonitor } from './monitor.js';
import { PersonalityEngine } from './personality-engine.js';
import { getPersonality, listPersonalities } from './personalities.js';
import { SimulatedRoomHub, SimulatedFree4TalkAdapter } from './adapters/simulated.js';
import { Free4TalkHttpAdapter } from './adapters/free4talk-http.js';
import type { Free4TalkAdapter } from './adapters/types.js';
import type {
  AccountInput,
  AccountRecord,
  AccountView,
  DashboardState,
  DashboardStats,
  IntegrationMode,
} from './types.js';

export interface ManagerOptions {
  config?: Partial<AppConfig>;
  /** Injectable for tests; otherwise read from F4T_MASTER_KEY or generated. */
  masterKey?: string;
}

/**
 * Application service layer. Owns every subsystem and exposes the use cases
 * the HTTP/WebSocket layer calls. No transport concerns live here.
 */
export class Manager {
  readonly config: AppConfig;
  readonly store: Store;
  readonly log: ActivityLog;
  readonly events: EventBus;
  readonly messages: MessageStore;
  readonly hub: SimulatedRoomHub;
  readonly adapter: Free4TalkAdapter;
  readonly engine: PersonalityEngine;
  readonly accounts: AccountService;
  readonly sessions: SessionManager;
  readonly room: SharedRoomController;
  readonly monitor: ConnectionMonitor;
  private readonly vault: SecretVault;
  private started = false;

  constructor(options: ManagerOptions = {}) {
    this.config = loadConfig(options.config);
    this.store = new Store(this.config.dbPath);
    this.vault = SecretVault.open(this.store, this.config.dataDir, options.masterKey ?? process.env.F4T_MASTER_KEY);
    this.log = new ActivityLog(this.store, this.config.maxLogEntries);
    this.events = new EventBus();
    this.messages = new MessageStore(this.store, this.config.maxMessages);
    this.hub = new SimulatedRoomHub();
    this.engine = new PersonalityEngine();

    const mode: IntegrationMode = this.config.integrationMode;
    this.adapter =
      mode === 'simulation'
        ? new SimulatedFree4TalkAdapter({ hub: this.hub })
        : new Free4TalkHttpAdapter();

    this.accounts = new AccountService(this.store, this.vault, this.log);
    this.sessions = new SessionManager({
      store: this.store,
      vault: this.vault,
      log: this.log,
      messages: this.messages,
      adapter: this.adapter,
      engine: this.engine,
      events: this.events,
      config: this.config,
      hub: this.hub,
      getTargetRoom: () => this.room.target,
    });
    this.room = new SharedRoomController(this.store, this.log, this.events, this.accounts, this.sessions);
    this.monitor = new ConnectionMonitor({
      config: this.config,
      log: this.log,
      hub: this.hub,
      messages: this.messages,
      events: this.events,
      sessions: this.sessions,
      room: this.room,
    });

    this.sessions.sync(this.accounts.list());
    this.log.info(
      'system',
      `ready (integration=${mode}, adapter=${this.adapter.id}, available=${this.adapter.available})`,
    );
    if (!this.adapter.available) {
      this.log.warn('system', this.adapter.description);
    }
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.seedAmbient();
    this.monitor.start();
    this.log.info('system', 'manager started');
    this.events.emit('snapshot', this.state());
  }

  async stop(): Promise<void> {
    if (!this.started) return;
    this.started = false;
    this.monitor.stop();
    await this.sessions.stopAll();
    this.log.info('system', 'manager stopped');
    this.store.close();
  }

  // ------------------------------------------------------------- dashboard

  state(): DashboardState {
    const target = this.room.target;
    const accounts = this.accounts.list();
    const snapshots = this.sessions.snapshots(target);
    const snapshotById = new Map(snapshots.map((s) => [s.accountId, s]));

    const views: AccountView[] = accounts.map((account) => {
      const snapshot = snapshotById.get(account.id);
      return {
        ...account,
        personalityName: safePersonalityName(account.personalityId),
        session:
          snapshot ??
          ({
            accountId: account.id,
            sessionId: null,
            contextId: null,
            status: account.hasSecret ? 'configured' : 'unconfigured',
            roomUrl: account.roomUrl,
            roomMatchesTarget: Boolean(account.roomUrl && target && account.roomUrl === target),
            health: { state: 'unknown', rttMs: null, lastHeartbeatAt: null, consecutiveFailures: 0 },
            messagesSent: 0,
            messagesReceived: 0,
            lastActivityAt: null,
            lastError: null,
            startedAt: null,
            stoppedAt: null,
            reconnectAttempts: 0,
          } as const),
      };
    });

    const stats: DashboardStats = {
      totalAccounts: views.length,
      configuredAccounts: views.filter((v) => v.hasSecret).length,
      connected: views.filter((v) => v.session.status === 'connected').length,
      disconnected: views.filter(
        (v) => v.session.status === 'disconnected' || v.session.status === 'error',
      ).length,
      paused: views.filter((v) => v.session.status === 'paused').length,
      activeAI: views.filter((v) => v.session.status === 'connected' && v.isAI).length,
      errors: views.filter((v) => v.session.status === 'error' || v.session.lastError !== null).length,
    };

    return {
      room: this.room.view(),
      stats,
      accounts: views,
      logs: this.log.history(120),
      messages: this.messages.recent(100),
      integration: {
        mode: this.config.integrationMode,
        adapterId: this.adapter.id,
        adapterAvailable: this.adapter.available,
        note: this.adapter.description,
      },
      serverTime: Date.now(),
    };
  }

  personalities() {
    return listPersonalities();
  }

  // ---------------------------------------------------------------- accounts

  createAccount(input: AccountInput): AccountView {
    const account = this.accounts.create(input);
    this.sessions.ensure(account);
    this.events.emit('account.created', account);
    this.events.emit('snapshot', this.state());
    return this.viewFor(account.id);
  }

  updateAccount(id: string, patch: Partial<AccountInput>): AccountView {
    const account = this.accounts.update(id, patch);
    const session = this.sessions.ensure(account);
    session.setAccount(account);
    this.events.emit('account.updated', account);
    this.events.emit('snapshot', this.state());
    return this.viewFor(account.id);
  }

  async deleteAccount(id: string): Promise<void> {
    const account = this.accounts.get(id);
    if (!account) throw new ValidationError(`unknown account: ${id}`);
    const session = this.sessions.get(id);
    if (session) {
      await session.stop('account deleted');
      session.dispose();
    }
    this.accounts.remove(id);
    this.events.emit('account.deleted', { id });
    this.events.emit('snapshot', this.state());
  }

  private viewFor(id: string): AccountView {
    const state = this.state();
    const view = state.accounts.find((a) => a.id === id);
    if (!view) throw new Error(`account disappeared: ${id}`);
    return view;
  }

  // -------------------------------------------------------------------- room

  setTargetRoom(rawUrl: string | null): DashboardState {
    if (rawUrl !== null) normalizeRoomUrl(rawUrl);
    this.room.setTarget(rawUrl);
    this.seedAmbient();
    this.events.emit('snapshot', this.state());
    return this.state();
  }

  assignAccount(id: string): DashboardState {
    this.room.assignAccount(id);
    this.events.emit('snapshot', this.state());
    return this.state();
  }

  assignAll(): DashboardState {
    this.room.assignAll();
    this.events.emit('snapshot', this.state());
    return this.state();
  }

  // ---------------------------------------------------------------- sessions

  async startAll(): Promise<DashboardState> {
    const result = await this.sessions.startAll();
    this.log.info('sessions', `start all: ${result.started} starting/started, ${result.failed} failed`);
    this.events.emit('snapshot', this.state());
    return this.state();
  }

  async stopAll(): Promise<DashboardState> {
    await this.sessions.stopAll();
    this.log.info('sessions', 'stop all: all sessions stopped');
    this.events.emit('snapshot', this.state());
    return this.state();
  }

  pauseAll(): DashboardState {
    this.sessions.pauseAll();
    this.log.info('sessions', 'pause all: live sessions paused');
    this.events.emit('snapshot', this.state());
    return this.state();
  }

  async startOne(id: string): Promise<DashboardState> {
    const session = this.requireSession(id);
    await session.start({ manual: true });
    this.events.emit('snapshot', this.state());
    return this.state();
  }

  async stopOne(id: string): Promise<DashboardState> {
    const session = this.requireSession(id);
    await session.stop('stopped by operator');
    this.events.emit('snapshot', this.state());
    return this.state();
  }

  pauseOne(id: string): DashboardState {
    const session = this.requireSession(id);
    if (session.currentStatus === 'paused') session.resume();
    else session.pause();
    this.events.emit('snapshot', this.state());
    return this.state();
  }

  async recoverOne(id: string): Promise<DashboardState> {
    await this.room.recoverAccount(id);
    this.events.emit('snapshot', this.state());
    return this.state();
  }

  async simulateDrop(id: string): Promise<DashboardState> {
    if (this.config.integrationMode !== 'simulation') {
      throw new ValidationError('simulated drop is only available in simulation mode');
    }
    const session = this.requireSession(id);
    const dropped = await session.simulateDrop();
    this.log.warn('sessions', dropped ? `simulated drop for ${id}` : `no live connection to drop for ${id}`, id);
    this.events.emit('snapshot', this.state());
    return this.state();
  }

  clearMessages(): DashboardState {
    this.messages.clear();
    this.events.emit('snapshot', this.state());
    return this.state();
  }

  private requireSession(id: string) {
    const session = this.sessions.get(id);
    if (!session) throw new ValidationError(`unknown account: ${id}`);
    return session;
  }

  // --------------------------------------------------------------- ambience

  private seedAmbient(): void {
    if (this.config.integrationMode !== 'simulation') return;
    const roomUrl = this.room.target;
    if (!roomUrl) return;
    for (let i = 0; i < this.config.ambientParticipants; i += 1) {
      this.hub.join(roomUrl, {
        memberId: `ambient_${i + 1}`,
        accountId: null,
        label: `Room Guest ${i + 1} (simulated)`,
        isAI: false,
        contextId: `ambient_ctx_${i + 1}`,
      });
    }
  }
}

function safePersonalityName(id: string): string {
  try {
    return getPersonality(id).name;
  } catch {
    return id;
  }
}

export { ValidationError };
export type { AccountRecord };