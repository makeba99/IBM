import type { Store } from './db.js';
import type { ActivityLog } from './logger.js';
import type { EventBus } from './events.js';
import type { AccountService } from './account-service.js';
import { ValidationError } from './account-service.js';
import type { SessionManager } from './session-manager.js';
import type { AccountRecord, RoomView } from './types.js';

export interface RoomVerification {
  ok: boolean;
  targetRoomUrl: string | null;
  violations: string[];
  checkedAccounts: number;
  checkedSessions: number;
}

/**
 * Central owner of the ONE target room.
 *
 * Invariants:
 *  - there is exactly one target room URL for the whole application;
 *  - every account is assigned to that URL (or explicitly unassigned);
 *  - a live session may only be "connected" while its room matches the target.
 */
export class SharedRoomController {
  private targetRoomUrl: string | null = null;

  constructor(
    private readonly store: Store,
    private readonly log: ActivityLog,
    private readonly events: EventBus,
    private readonly accounts: AccountService,
    private readonly sessions: SessionManager,
  ) {
    const row = this.store.db
      .prepare('SELECT target_room_url FROM room_config WHERE id = 1')
      .get() as { target_room_url: string | null } | undefined;
    this.targetRoomUrl = row?.target_room_url ?? null;
  }

  get target(): string | null {
    return this.targetRoomUrl;
  }

  setTarget(rawUrl: string | null): { changed: boolean; targetRoomUrl: string | null } {
    const url = rawUrl === null ? null : normalizeRoomUrl(rawUrl);
    const changed = url !== this.targetRoomUrl;
    this.targetRoomUrl = url;

    this.store.db
      .prepare(
        `INSERT INTO room_config (id, target_room_url, updated_at) VALUES (1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET target_room_url = excluded.target_room_url, updated_at = excluded.updated_at`,
      )
      .run(url, Date.now());

    this.log.info('room', url ? `target room set to ${url}` : 'target room cleared');
    this.events.emit('room.updated', this.view());
    return { changed, targetRoomUrl: url };
  }

  /** Assign one account to the shared room, stopping it if it is live elsewhere. */
  assignAccount(accountId: string): AccountRecord {
    if (!this.targetRoomUrl) throw new ValidationError('no target room configured');
    const existing = this.accounts.get(accountId);
    if (!existing) throw new ValidationError(`unknown account: ${accountId}`);

    const session = this.sessions.get(accountId);
    if (session && session.currentStatus === 'connected' && session.roomUrl !== this.targetRoomUrl) {
      void session.stop(`reassigned from ${session.roomUrl ?? 'no room'} to shared room`).catch(() => undefined);
    }

    const updated = this.accounts.assignToRoom(accountId, this.targetRoomUrl);
    this.sessions.ensure(updated);
    this.log.info('room', `account "${updated.label}" assigned to ${this.targetRoomUrl}`, accountId);
    this.events.emit('account.updated', updated);
    return updated;
  }

  /** Assign every account to the shared room. Returns how many changed. */
  assignAll(): number {
    if (!this.targetRoomUrl) throw new ValidationError('no target room configured');

    const changed = this.accounts.assignAllToRoom(this.targetRoomUrl);
    for (const account of this.accounts.list()) {
      const session = this.sessions.ensure(account);
      if (session.currentStatus === 'connected' && session.roomUrl !== this.targetRoomUrl) {
        void session.stop(`reassigned to shared room ${this.targetRoomUrl}`).catch(() => undefined);
      }
    }
    this.log.info('room', `assigned ${changed} account(s) to ${this.targetRoomUrl}`);
    this.events.emit('room.updated', this.view());
    return changed;
  }

  verify(): RoomVerification {
    const violations: string[] = [];
    const accounts = this.accounts.list();
    const target = this.targetRoomUrl;

    if (!target) {
      violations.push('no target room configured');
      return { ok: false, targetRoomUrl: null, violations, checkedAccounts: accounts.length, checkedSessions: 0 };
    }

    for (const account of accounts) {
      if (account.roomUrl !== target) {
        violations.push(`account "${account.label}" is not assigned to the shared room`);
      }
    }

    const sessions = this.sessions.snapshots(target);
    for (const snapshot of sessions) {
      if (snapshot.status === 'connected' || snapshot.status === 'paused') {
        if (!snapshot.roomMatchesTarget) {
          violations.push(
            `session for account ${snapshot.accountId} is in ${snapshot.roomUrl ?? 'no room'} instead of ${target}`,
          );
        }
      }
    }

    return {
      ok: violations.length === 0,
      targetRoomUrl: target,
      violations,
      checkedAccounts: accounts.length,
      checkedSessions: sessions.length,
    };
  }

  view(): RoomView {
    const verification = this.verify();
    const accounts = this.accounts.list();
    const snapshots = this.sessions.snapshots(this.targetRoomUrl);

    const connectedAccounts = snapshots.filter(
      (s) => s.status === 'connected' && s.roomMatchesTarget,
    ).length;

    return {
      targetRoomUrl: this.targetRoomUrl,
      configured: Boolean(this.targetRoomUrl),
      verified: verification.ok,
      violations: verification.violations,
      connectedAccounts,
      assignedAccounts: accounts.filter((a) => a.roomUrl === this.targetRoomUrl).length,
    };
  }

  async recoverAccount(accountId: string): Promise<void> {
    const session = this.sessions.get(accountId);
    if (!session) throw new ValidationError(`unknown session: ${accountId}`);
    await session.recover();
  }
}

export function normalizeRoomUrl(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === '') throw new ValidationError('room URL must not be empty');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ValidationError('room URL must be a valid absolute URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ValidationError('room URL must use http or https');
  }
  return trimmed;
}