import type { Store } from './db.js';
import type { LogEntry, LogLevel } from './types.js';

type LogSubscriber = (entry: LogEntry) => void;

/**
 * Append-only activity log. Persists to SQLite and keeps an in-memory ring
 * buffer for the dashboard snapshot + WebSocket stream.
 */
export class ActivityLog {
  private readonly subscribers = new Set<LogSubscriber>();
  private readonly ring: LogEntry[] = [];
  private lastId: number;

  constructor(
    private readonly store: Store,
    private readonly maxEntries: number,
  ) {
    const row = store.db.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM activity_logs').get() as { id: number };
    this.lastId = row.id;
  }

  record(level: LogLevel, scope: string, message: string, accountId: string | null = null): LogEntry {
    const ts = Date.now();
    this.store.db
      .prepare('INSERT INTO activity_logs (ts, level, scope, account_id, message) VALUES (?, ?, ?, ?, ?)')
      .run(ts, level, scope, accountId, message);

    const entry: LogEntry = { id: ++this.lastId, ts, level, scope, accountId, message };
    this.ring.push(entry);
    if (this.ring.length > this.maxEntries) this.ring.splice(0, this.ring.length - this.maxEntries);

    for (const sub of this.subscribers) {
      try {
        sub(entry);
      } catch {
        /* a broken subscriber must never break logging */
      }
    }
    return entry;
  }

  debug(scope: string, message: string, accountId: string | null = null): void {
    this.record('debug', scope, message, accountId);
  }
  info(scope: string, message: string, accountId: string | null = null): void {
    this.record('info', scope, message, accountId);
  }
  warn(scope: string, message: string, accountId: string | null = null): void {
    this.record('warn', scope, message, accountId);
  }
  error(scope: string, message: string, accountId: string | null = null): void {
    this.record('error', scope, message, accountId);
  }

  history(limit = 100): LogEntry[] {
    const rows = this.store.db
      .prepare('SELECT id, ts, level, scope, account_id, message FROM activity_logs ORDER BY id DESC LIMIT ?')
      .all(limit) as Array<Omit<LogEntry, 'accountId'> & { account_id: string | null }>;
    return rows
      .map((r) => ({
        id: r.id,
        ts: r.ts,
        level: r.level as LogLevel,
        scope: r.scope,
        accountId: r.account_id,
        message: r.message,
      }))
      .reverse();
  }

  subscribe(sub: LogSubscriber): () => void {
    this.subscribers.add(sub);
    return () => this.subscribers.delete(sub);
  }
}