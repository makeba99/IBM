import { randomUUID } from 'node:crypto';
import type {
  AdapterConnection,
  AdapterMessage,
  ConnectParams,
  ConnectionAck,
  ConnectionHealthResult,
  Free4TalkAdapter,
  SessionContext,
} from './types.js';

export interface RoomMember {
  memberId: string;
  accountId: string | null;
  label: string;
  isAI: boolean;
  contextId: string;
  joinedAt: number;
}

/**
 * In-memory multi-account room used by the private simulation.
 *
 * Membership is real within this process: a join is only acknowledged after
 * the member is present in the room's member map, and `send` only reaches
 * accounts that are actually in the same room. This is what makes
 * "connected" a confirmed state rather than an assumption.
 */
export class SimulatedRoomHub {
  private readonly rooms = new Map<string, Map<string, RoomMember>>();

  join(roomUrl: string, member: Omit<RoomMember, 'joinedAt'>): RoomMember {
    const room = this.rooms.get(roomUrl) ?? new Map<string, RoomMember>();
    const existing = room.get(member.memberId);
    if (existing) return existing;
    const joined: RoomMember = { ...member, joinedAt: Date.now() };
    room.set(member.memberId, joined);
    this.rooms.set(roomUrl, room);
    return joined;
  }

  leave(roomUrl: string, memberId: string): boolean {
    const room = this.rooms.get(roomUrl);
    if (!room) return false;
    const removed = room.delete(memberId);
    if (room.size === 0) this.rooms.delete(roomUrl);
    return removed;
  }

  member(roomUrl: string, memberId: string): RoomMember | undefined {
    return this.rooms.get(roomUrl)?.get(memberId);
  }

  members(roomUrl: string): RoomMember[] {
    return [...(this.rooms.get(roomUrl)?.values() ?? [])];
  }

  memberCount(roomUrl: string): number {
    return this.rooms.get(roomUrl)?.size ?? 0;
  }

  roomUrls(): string[] {
    return [...this.rooms.keys()];
  }

  /** Force-remove a member (used to exercise disconnect detection). */
  disconnect(roomUrl: string, memberId: string): boolean {
    return this.leave(roomUrl, memberId);
  }

  /** Deliver a message to every member except the sender. */
  broadcast(roomUrl: string, message: AdapterMessage, exceptMemberId?: string): AdapterMessage[] {
    const delivered: AdapterMessage[] = [];
    for (const member of this.members(roomUrl)) {
      if (member.memberId === exceptMemberId) continue;
      const connection = this.connections.get(member.memberId);
      if (!connection) continue;
      delivered.push(message);
      connection.dispatch(message);
    }
    return delivered;
  }

  private readonly connections = new Map<string, SimulatedConnection>();

  register(connection: SimulatedConnection): void {
    this.connections.set(connection.ack.memberId, connection);
  }

  unregister(memberId: string): void {
    this.connections.delete(memberId);
  }

  hasConnection(memberId: string): boolean {
    return this.connections.has(memberId);
  }
}

class SimulatedConnection implements AdapterConnection {
  readonly ack: ConnectionAck;
  private readonly handlers = new Set<(m: AdapterMessage) => void>();
  private closed = false;

  constructor(
    readonly accountId: string,
    readonly context: SessionContext,
    roomUrl: string,
    memberId: string,
    private readonly label: string,
    private readonly hub: SimulatedRoomHub,
  ) {
    this.ack = {
      confirmed: true,
      roomUrl,
      memberId,
      serverTime: Date.now(),
      detail: 'simulated room membership confirmed',
    };
  }

  dispatch(message: AdapterMessage): void {
    if (this.closed) return;
    for (const handler of this.handlers) {
      try {
        handler(message);
      } catch {
        /* listener errors must not break the room */
      }
    }
  }

  get contextId(): string {
    return this.context.contextId;
  }

  async send(text: string): Promise<AdapterMessage | null> {
    if (this.closed) throw new Error('connection is closed');
    const message: AdapterMessage = {
      id: `sim_${randomUUID()}`,
      roomUrl: this.ack.roomUrl,
      authorId: this.ack.memberId,
      accountId: this.accountId,
      authorLabel: this.label,
      isAI: true,
      content: text,
      createdAt: Date.now(),
    };
    this.hub.broadcast(this.ack.roomUrl, message, this.ack.memberId);
    return message;
  }

  async health(): Promise<ConnectionHealthResult> {
    if (this.closed) return { ok: false, rttMs: null, detail: 'connection closed' };
    if (!this.hub.hasConnection(this.ack.memberId)) {
      return { ok: false, rttMs: null, detail: 'member no longer present in room' };
    }
    if (!this.hub.member(this.ack.roomUrl, this.ack.memberId)) {
      return { ok: false, rttMs: null, detail: 'room membership lost' };
    }
    return { ok: true, rttMs: 1 + (this.ack.memberId.length % 4) };
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.handlers.clear();
    this.hub.leave(this.ack.roomUrl, this.ack.memberId);
    this.hub.unregister(this.ack.memberId);
  }

  onMessage(handler: (message: AdapterMessage) => void): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }
}

export interface SimulatedAdapterOptions {
  hub: SimulatedRoomHub;
  /** Optional artificial join latency to exercise the "connecting" state. */
  joinDelayMs?: number;
}

/**
 * Private multi-account simulation of the Free4Talk room protocol.
 * It never touches the real platform, never solves CAPTCHAs and never
 * claims a join that the local room hub did not confirm.
 */
export class SimulatedFree4TalkAdapter implements Free4TalkAdapter {
  readonly id = 'simulated-free4talk';
  readonly available = true;
  readonly description =
    'Private in-process simulation of a Free4Talk room. Membership is confirmed by the local room hub; no external network calls are made.';

  constructor(private readonly options: SimulatedAdapterOptions) {}

  async connect(params: ConnectParams): Promise<AdapterConnection> {
    if (!params.roomUrl || !params.roomUrl.startsWith('http')) {
      throw new Error('a valid room URL is required');
    }
    if (this.options.joinDelayMs) {
      await new Promise((resolve) => setTimeout(resolve, this.options.joinDelayMs));
    }

    const memberId = `sim_${params.accountId}`;
    // Join first, then build the connection only if membership is confirmed.
    const member = this.options.hub.join(params.roomUrl, {
      memberId,
      accountId: params.accountId,
      label: params.label,
      isAI: params.isAI,
      contextId: params.context.contextId,
    });

    if (member.memberId !== memberId || member.contextId !== params.context.contextId) {
      throw new Error('room hub did not confirm membership');
    }

    const connection = new SimulatedConnection(
      params.accountId,
      params.context,
      params.roomUrl,
      memberId,
      params.label,
      this.options.hub,
    );
    this.options.hub.register(connection);
    return connection;
  }
}