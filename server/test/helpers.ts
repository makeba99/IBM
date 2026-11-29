import { mkdtempSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Manager } from '../src/orchestrator.js';
import type { AppConfig } from '../src/config.js';

export interface TestContext {
  manager: Manager;
  dir: string;
  cleanup: () => void;
}

export function makeManager(overrides: Partial<AppConfig> = {}): TestContext {
  const dir = mkdtempSync(join(tmpdir(), 'f4t-test-'));
  const manager = new Manager({
    masterKey: randomBytes(32).toString('base64'),
    config: {
      dataDir: dir,
      dbPath: join(dir, 'test.db'),
      heartbeatIntervalMs: 60,
      heartbeatFailureThreshold: 2,
      reconnectBackoffMs: 60,
      reconnectMaxAttempts: 4,
      ambientParticipants: 0,
      maxLogEntries: 200,
      maxMessages: 200,
      ...overrides,
    },
  });

  return {
    manager,
    dir,
    cleanup: () => {
      try {
        manager.store.close();
      } catch {
        /* already closed */
      }
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export const ROOM_A = 'https://free4talk.example/room/alpha';
export const ROOM_B = 'https://free4talk.example/room/beta';

export function accountInput(label: string, personalityId: string, extra: Record<string, unknown> = {}) {
  return {
    label,
    authMethod: 'session_cookie' as const,
    personalityId,
    language: 'en',
    proficiency: 'fluent' as const,
    isAI: true,
    secret: { cookie: `session-${label}` },
    ...extra,
  };
}

export async function waitFor(
  predicate: () => boolean,
  timeoutMs = 4000,
  intervalMs = 25,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error('waitFor timed out');
}