import type { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * `node:sqlite` is loaded through `createRequire` so test runners and bundlers
 * that do not know the module id still defer to the Node runtime.
 */
const require = createRequire(import.meta.url);
const { DatabaseSync: DatabaseSyncCtor } = require('node:sqlite') as typeof import('node:sqlite');

/**
 * SQLite persistence via the built-in `node:sqlite` module (Node >= 22.5).
 * No native build step is required.
 */
export class Store {
  readonly db: DatabaseSync;

  constructor(dbPath: string) {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSyncCtor(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS accounts (
        id            TEXT PRIMARY KEY,
        label         TEXT NOT NULL,
        auth_method   TEXT NOT NULL,
        personality_id TEXT NOT NULL,
        language      TEXT NOT NULL,
        proficiency   TEXT NOT NULL,
        room_url      TEXT,
        is_ai         INTEGER NOT NULL DEFAULT 1,
        has_secret    INTEGER NOT NULL DEFAULT 0,
        created_at    INTEGER NOT NULL,
        updated_at    INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS account_secrets (
        account_id  TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
        ciphertext  TEXT NOT NULL,
        iv          TEXT NOT NULL,
        tag         TEXT NOT NULL,
        updated_at  INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS room_config (
        id              INTEGER PRIMARY KEY CHECK (id = 1),
        target_room_url TEXT,
        updated_at      INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        account_id      TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
        session_id      TEXT,
        context_id      TEXT,
        status          TEXT NOT NULL,
        room_url        TEXT,
        started_at      INTEGER,
        stopped_at      INTEGER,
        messages_sent   INTEGER NOT NULL DEFAULT 0,
        messages_received INTEGER NOT NULL DEFAULT 0,
        last_error      TEXT,
        reconnect_attempts INTEGER NOT NULL DEFAULT 0,
        updated_at      INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS activity_logs (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        ts         INTEGER NOT NULL,
        level      TEXT NOT NULL,
        scope      TEXT NOT NULL,
        account_id TEXT,
        message    TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_logs_ts ON activity_logs(ts DESC);

      CREATE TABLE IF NOT EXISTS messages (
        id          TEXT PRIMARY KEY,
        room_url    TEXT NOT NULL,
        account_id  TEXT,
        author_label TEXT NOT NULL,
        is_ai       INTEGER NOT NULL,
        content     TEXT NOT NULL,
        kind        TEXT NOT NULL,
        created_at  INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_messages_ts ON messages(created_at DESC);
    `);
  }

  close(): void {
    this.db.close();
  }
}