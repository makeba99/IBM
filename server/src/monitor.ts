import { randomUUID } from 'node:crypto';
import type { AppConfig } from './config.js';
import type { ActivityLog } from './logger.js';
import type { MessageStore } from './message-store.js';
import type { EventBus } from './events.js';
import type { SimulatedRoomHub } from './adapters/simulated.js';
import type { AdapterMessage } from './adapters/types.js';
import type { SessionManager } from './session-manager.js';
import type { SharedRoomController } from './shared-room-controller.js';

const AMBIENT_LINES = [
  'just joined, what did I miss?',
  'anyone want to pick a topic?',
  'that is a good question',
  'I have been lurking for a bit',
  'this room is busier than usual',
  'brb, refilling coffee',
  'what time is it where you are?',
  'okay I am caught up now',
];

/**
 * Periodic reliability sweep:
 *  - asks every live session for a fresh heartbeat (detects silent drops);
 *  - keeps a couple of simulated bystanders talking so AI participants have
 *    something to react to (simulation mode only).
 */
export class ConnectionMonitor {
  private timer: NodeJS.Timeout | null = null;
  private ambientIndex = 0;

  constructor(
    private readonly deps: {
      config: AppConfig;
      log: ActivityLog;
      hub: SimulatedRoomHub;
      messages: MessageStore;
      events: EventBus;
      sessions: SessionManager;
      room: SharedRoomController;
    },
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, Math.max(2000, this.deps.config.heartbeatIntervalMs));
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async tick(): Promise<void> {
    for (const session of this.deps.sessions.list()) {
      if (session.currentStatus !== 'connected') continue;
      try {
        await session.checkNow();
      } catch (error) {
        this.deps.log.warn(
          'monitor',
          `heartbeat check failed for ${session.accountId}: ${error instanceof Error ? error.message : String(error)}`,
          session.accountId,
        );
      }
    }
    this.ambientTick();
  }

  private ambientTick(): void {
    const roomUrl = this.deps.room.target;
    if (!roomUrl || this.deps.config.ambientParticipants <= 0) return;

    const members = this.deps.hub.members(roomUrl).filter((m) => m.accountId === null);
    if (members.length === 0) return;
    // Only chatter while at least one account is actually connected.
    const hasLiveAccount = this.deps.sessions
      .list()
      .some((s) => s.currentStatus === 'connected' && s.roomUrl === roomUrl);
    if (!hasLiveAccount) return;

    const member = members[this.ambientIndex % members.length]!;
    this.ambientIndex += 1;
    const line = AMBIENT_LINES[this.ambientIndex % AMBIENT_LINES.length]!;

    const message: AdapterMessage = {
      id: `amb_${randomUUID()}`,
      roomUrl,
      authorId: member.memberId,
      accountId: null,
      authorLabel: member.label,
      isAI: false,
      content: line,
      createdAt: Date.now(),
    };
    this.deps.hub.broadcast(roomUrl, message, member.memberId);
  }
}