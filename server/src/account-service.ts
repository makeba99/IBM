import { randomUUID } from 'node:crypto';
import type { Store } from './db.js';
import type { ActivityLog } from './logger.js';
import { getPersonality } from './personalities.js';
import type { SecretVault } from './vault.js';
import {
  AUTH_METHODS,
  PROFICIENCIES,
  type AccountInput,
  type AccountRecord,
  type AccountSecretInput,
  type AuthMethod,
  type Proficiency,
} from './types.js';

interface AccountRow {
  id: string;
  label: string;
  auth_method: string;
  personality_id: string;
  language: string;
  proficiency: string;
  room_url: string | null;
  is_ai: number;
  has_secret: number;
  created_at: number;
  updated_at: number;
}

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

function rowToAccount(row: AccountRow): AccountRecord {
  return {
    id: row.id,
    label: row.label,
    authMethod: row.auth_method as AuthMethod,
    personalityId: row.personality_id,
    language: row.language,
    proficiency: row.proficiency as Proficiency,
    roomUrl: row.room_url,
    isAI: row.is_ai === 1,
    hasSecret: row.has_secret === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class AccountService {
  constructor(
    private readonly store: Store,
    private readonly vault: SecretVault,
    private readonly log: ActivityLog,
  ) {}

  list(): AccountRecord[] {
    const rows = this.store.db
      .prepare('SELECT * FROM accounts ORDER BY created_at ASC')
      .all() as unknown as AccountRow[];
    return rows.map(rowToAccount);
  }

  get(id: string): AccountRecord | null {
    const row = this.store.db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as AccountRow | undefined;
    return row ? rowToAccount(row) : null;
  }

  create(input: AccountInput): AccountRecord {
    const label = requireLabel(input.label);
    const authMethod = requireAuthMethod(input.authMethod);
    requirePersonality(input.personalityId);
    const language = requireLanguage(input.language);
    const proficiency = requireProficiency(input.proficiency);

    const id = `acc_${randomUUID()}`;
    const now = Date.now();
    const hasSecret = Boolean(input.secret && Object.keys(input.secret).length > 0);

    this.store.db
      .prepare(
        `INSERT INTO accounts
           (id, label, auth_method, personality_id, language, proficiency, room_url, is_ai, has_secret, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
      )
      .run(
        id,
        label,
        authMethod,
        input.personalityId,
        language,
        proficiency,
        input.isAI === false ? 0 : 1,
        hasSecret ? 1 : 0,
        now,
        now,
      );

    if (hasSecret) this.vault.set(id, input.secret);
    if (!hasSecret) {
      this.store.db.prepare('UPDATE accounts SET has_secret = 0 WHERE id = ?').run(id);
    }

    this.log.info('accounts', `account "${label}" created (${authMethod})`, id);
    return this.get(id)!;
  }

  update(id: string, patch: Partial<AccountInput>): AccountRecord {
    const existing = this.get(id);
    if (!existing) throw new ValidationError(`unknown account: ${id}`);

    const label = patch.label === undefined ? existing.label : requireLabel(patch.label);
    const authMethod = patch.authMethod === undefined ? existing.authMethod : requireAuthMethod(patch.authMethod);
    const personalityId = patch.personalityId === undefined ? existing.personalityId : patch.personalityId;
    requirePersonality(personalityId);
    const language = patch.language === undefined ? existing.language : requireLanguage(patch.language);
    const proficiency = patch.proficiency === undefined ? existing.proficiency : requireProficiency(patch.proficiency);
    const isAI = patch.isAI === undefined ? existing.isAI : patch.isAI;

    let hasSecret = existing.hasSecret;
    if (patch.secret !== undefined) {
      this.vault.set(id, patch.secret);
      hasSecret = Boolean(patch.secret && Object.keys(patch.secret).length > 0);
    }

    this.store.db
      .prepare(
        `UPDATE accounts
           SET label = ?, auth_method = ?, personality_id = ?, language = ?, proficiency = ?,
               is_ai = ?, has_secret = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(label, authMethod, personalityId, language, proficiency, isAI ? 1 : 0, hasSecret ? 1 : 0, Date.now(), id);

    this.log.info('accounts', `account "${label}" updated`, id);
    return this.get(id)!;
  }

  remove(id: string): void {
    const existing = this.get(id);
    if (!existing) throw new ValidationError(`unknown account: ${id}`);
    this.store.db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
    this.vault.delete(id);
    this.log.info('accounts', `account "${existing.label}" deleted`, id);
  }

  setSecret(id: string, secret: AccountSecretInput | null): void {
    const existing = this.get(id);
    if (!existing) throw new ValidationError(`unknown account: ${id}`);
    this.vault.set(id, secret);
    this.store.db
      .prepare('UPDATE accounts SET has_secret = ?, updated_at = ? WHERE id = ?')
      .run(secret && Object.keys(secret).length > 0 ? 1 : 0, Date.now(), id);
  }

  hasSecret(id: string): boolean {
    return this.vault.has(id);
  }

  /** Room assignment is the only shared state; it always points at one URL. */
  assignToRoom(id: string, roomUrl: string | null): AccountRecord {
    const existing = this.get(id);
    if (!existing) throw new ValidationError(`unknown account: ${id}`);
    this.store.db
      .prepare('UPDATE accounts SET room_url = ?, updated_at = ? WHERE id = ?')
      .run(roomUrl, Date.now(), id);
    return this.get(id)!;
  }

  assignAllToRoom(roomUrl: string): number {
    const now = Date.now();
    const result = this.store.db
      .prepare('UPDATE accounts SET room_url = ?, updated_at = ? WHERE room_url IS NOT ?')
      .run(roomUrl, now, roomUrl);
    return Number(result.changes ?? 0);
  }

  count(): number {
    const row = this.store.db.prepare('SELECT COUNT(*) AS n FROM accounts').get() as { n: number };
    return Number(row.n);
  }
}

function requireLabel(label: string): string {
  if (typeof label !== 'string' || label.trim().length === 0) {
    throw new ValidationError('label is required');
  }
  if (label.trim().length > 48) throw new ValidationError('label must be 48 characters or fewer');
  return label.trim();
}

function requireAuthMethod(method: AuthMethod): AuthMethod {
  if (!AUTH_METHODS.includes(method)) {
    throw new ValidationError(`authMethod must be one of: ${AUTH_METHODS.join(', ')}`);
  }
  return method;
}

function requirePersonality(id: string): string {
  try {
    getPersonality(id);
    return id;
  } catch {
    throw new ValidationError(`unknown personality: ${id}`);
  }
}

function requireLanguage(language: string): string {
  if (typeof language !== 'string' || language.trim().length === 0) {
    throw new ValidationError('language is required');
  }
  return language.trim().slice(0, 16);
}

function requireProficiency(p: Proficiency): Proficiency {
  if (!PROFICIENCIES.includes(p)) {
    throw new ValidationError(`proficiency must be one of: ${PROFICIENCIES.join(', ')}`);
  }
  return p;
}