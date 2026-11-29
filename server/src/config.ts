import type { IntegrationMode } from './types.js';

export interface AppConfig {
  host: string;
  port: number;
  dataDir: string;
  dbPath: string;
  integrationMode: IntegrationMode;
  /** Simulated bystanders in the room so AI participants have something to react to. */
  ambientParticipants: number;
  heartbeatIntervalMs: number;
  /** A session is considered down after this many consecutive failed heartbeats. */
  heartbeatFailureThreshold: number;
  reconnectMaxAttempts: number;
  reconnectBackoffMs: number;
  maxLogEntries: number;
  maxMessages: number;
}

function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const dataDir = process.env.F4T_DATA_DIR ?? new URL('../../data', import.meta.url).pathname;
  const mode = (process.env.F4T_INTEGRATION_MODE ?? 'simulation').toLowerCase();

  return {
    host: process.env.F4T_HOST ?? '127.0.0.1',
    port: intFromEnv('F4T_PORT', 8787),
    dataDir,
    dbPath: process.env.F4T_DB_PATH ?? `${dataDir}/free4talk-manager.db`,
    integrationMode: mode === 'free4talk' ? 'free4talk' : 'simulation',
    ambientParticipants: intFromEnv('F4T_AMBIENT', 2),
    heartbeatIntervalMs: intFromEnv('F4T_HEARTBEAT_MS', 4000),
    heartbeatFailureThreshold: intFromEnv('F4T_HEARTBEAT_FAILURES', 3),
    reconnectMaxAttempts: intFromEnv('F4T_RECONNECT_MAX', 5),
    reconnectBackoffMs: intFromEnv('F4T_RECONNECT_BACKOFF_MS', 2000),
    maxLogEntries: intFromEnv('F4T_MAX_LOGS', 400),
    maxMessages: intFromEnv('F4T_MAX_MESSAGES', 300),
    ...overrides,
  };
}