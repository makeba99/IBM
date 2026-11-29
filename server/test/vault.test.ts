import { describe, expect, it } from 'vitest';
import { SecretVault } from '../src/vault.js';
import { Store } from '../src/db.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function makeVault() {
  const dir = mkdtempSync(join(tmpdir(), 'f4t-vault-'));
  const store = new Store(join(dir, 'vault.db'));
  const vault = SecretVault.withKey(store, randomBytes(32));
  const seed = store.db.prepare(
    `INSERT OR IGNORE INTO accounts (id, label, auth_method, personality_id, language, proficiency, room_url, is_ai, has_secret, created_at, updated_at)
     VALUES (?, ?, 'session_cookie', 'nova', 'en', 'fluent', NULL, 1, 0, 0, 0)`,
  );
  seed.run('acc_a', 'A');
  seed.run('acc_b', 'B');
  seed.run('acc_missing', 'M');
  return { dir, store, vault, cleanup: () => { store.close(); rmSync(dir, { recursive: true, force: true }); } };
}

describe('SecretVault', () => {
  it('keeps each account secret isolated and encrypted at rest', () => {
    const { store, vault, cleanup } = makeVault();
    try {
      vault.set('acc_a', { cookie: 'cookie-a', token: 'token-a' });
      vault.set('acc_b', { cookie: 'cookie-b' });

      expect(vault.get('acc_a')).toEqual({ cookie: 'cookie-a', token: 'token-a' });
      expect(vault.get('acc_b')).toEqual({ cookie: 'cookie-b' });
      expect(vault.get('acc_missing')).toBeNull();

      const rows = store.db.prepare('SELECT account_id, ciphertext FROM account_secrets').all() as Array<{
        account_id: string;
        ciphertext: string;
      }>;
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row.ciphertext).not.toContain('cookie-');
        expect(row.ciphertext).not.toContain('token-');
      }
    } finally {
      cleanup();
    }
  });

  it('overwrites and deletes per account without touching other accounts', () => {
    const { vault, cleanup } = makeVault();
    try {
      vault.set('acc_a', { cookie: 'one' });
      vault.set('acc_b', { cookie: 'two' });
      vault.set('acc_a', { cookie: 'updated' });
      expect(vault.get('acc_a')).toEqual({ cookie: 'updated' });
      expect(vault.get('acc_b')).toEqual({ cookie: 'two' });

      vault.delete('acc_a');
      expect(vault.has('acc_a')).toBe(false);
      expect(vault.get('acc_a')).toBeNull();
      expect(vault.get('acc_b')).toEqual({ cookie: 'two' });
    } finally {
      cleanup();
    }
  });

  it('fails closed when the ciphertext is tampered with', () => {
    const { store, vault, cleanup } = makeVault();
    try {
      vault.set('acc_a', { cookie: 'secret-value' });
      store.db.prepare('UPDATE account_secrets SET ciphertext = ? WHERE account_id = ?').run('AAAA', 'acc_a');
      expect(() => vault.get('acc_a')).toThrow();
    } finally {
      cleanup();
    }
  });
});