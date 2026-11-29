import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Store } from './db.js';
import type { AccountSecret, AccountSecretInput } from './types.js';

const ALGO = 'aes-256-gcm';

/**
 * Per-account encrypted secret storage.
 *
 * Every account gets its own ciphertext row, its own random IV and its own
 * auth tag. There is no code path that reads one account's secret while
 * serving another account, and secrets are never returned over the API.
 */
export class SecretVault {
  private constructor(
    private readonly store: Store,
    private readonly key: Buffer,
  ) {}

  static open(store: Store, dataDir: string, keyFromEnv?: string): SecretVault {
    const key = SecretVault.resolveKey(dataDir, keyFromEnv);
    return new SecretVault(store, key);
  }

  /** Test helper: build a vault with an explicit 32-byte key. */
  static withKey(store: Store, key: Buffer): SecretVault {
    if (key.length !== 32) throw new Error('master key must be 32 bytes');
    return new SecretVault(store, key);
  }

  private static resolveKey(dataDir: string, keyFromEnv?: string): Buffer {
    if (keyFromEnv && keyFromEnv.trim() !== '') {
      const buf = Buffer.from(keyFromEnv, 'base64');
      if (buf.length === 32) return buf;
      // Allow a raw passphrase too, derived to 32 bytes.
      return createHash('sha256').update(keyFromEnv, 'utf8').digest();
    }
    const keyPath = join(dataDir, 'master.key');
    if (existsSync(keyPath)) {
      const buf = readFileSync(keyPath);
      if (buf.length === 32) return buf;
    }
    const generated = randomBytes(32);
    writeFileSync(keyPath, generated, { mode: 0o600 });
    try {
      chmodSync(keyPath, 0o600);
    } catch {
      /* best effort on platforms without POSIX modes */
    }
    return generated;
  }

  has(accountId: string): boolean {
    const row = this.store.db
      .prepare('SELECT 1 AS ok FROM account_secrets WHERE account_id = ?')
      .get(accountId) as { ok: number } | undefined;
    return row !== undefined;
  }

  set(accountId: string, secret: AccountSecretInput | null | undefined): void {
    if (!secret || Object.keys(secret).length === 0) {
      this.delete(accountId);
      return;
    }
    const iv = randomBytes(12);
    const cipher = createCipheriv(ALGO, this.key, iv);
    const plaintext = Buffer.from(JSON.stringify(secret), 'utf8');
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();

    this.store.db
      .prepare(
        `INSERT INTO account_secrets (account_id, ciphertext, iv, tag, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(account_id) DO UPDATE SET
           ciphertext = excluded.ciphertext,
           iv = excluded.iv,
           tag = excluded.tag,
           updated_at = excluded.updated_at`,
      )
      .run(accountId, ciphertext.toString('base64'), iv.toString('base64'), tag.toString('base64'), Date.now());
  }

  get(accountId: string): AccountSecret | null {
    const row = this.store.db
      .prepare('SELECT ciphertext, iv, tag FROM account_secrets WHERE account_id = ?')
      .get(accountId) as { ciphertext: string; iv: string; tag: string } | undefined;
    if (!row) return null;

    const decipher = createDecipheriv(ALGO, this.key, Buffer.from(row.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(row.tag, 'base64'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(row.ciphertext, 'base64')),
      decipher.final(),
    ]);
    return JSON.parse(plaintext.toString('utf8')) as AccountSecret;
  }

  delete(accountId: string): void {
    this.store.db.prepare('DELETE FROM account_secrets WHERE account_id = ?').run(accountId);
  }
}

export function newId(prefix: string): string {
  return `${prefix}_${randomUUID()}`;
}