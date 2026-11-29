/**
 * Shared domain types for the Free4Talk multi-account same-room manager.
 *
 * Design rule enforced throughout the codebase: an account's credentials and
 * session storage are private to that account. Nothing in these types is
 * shared between accounts except the *target room URL*, which is the single
 * piece of state the SharedRoomController owns.
 */

export type AuthMethod =
  | 'session_cookie'
  | 'oauth_token'
  | 'device_code'
  | 'manual_import';

export const AUTH_METHODS: readonly AuthMethod[] = [
  'session_cookie',
  'oauth_token',
  'device_code',
  'manual_import',
] as const;

export type Proficiency = 'native' | 'fluent' | 'conversational' | 'basic';

export const PROFICIENCIES: readonly Proficiency[] = [
  'native',
  'fluent',
  'conversational',
  'basic',
] as const;

export interface LanguagePreference {
  /** BCP-47-ish short code, e.g. "en", "es", "zh". */
  language: string;
  proficiency: Proficiency;
}

export type AccountStatus =
  | 'unconfigured'
  | 'configured'
  | 'connecting'
  | 'connected'
  | 'paused'
  | 'disconnected'
  | 'error'
  | 'stopped';

export const ACCOUNT_STATUSES: readonly AccountStatus[] = [
  'unconfigured',
  'configured',
  'connecting',
  'connected',
  'paused',
  'disconnected',
  'error',
  'stopped',
] as const;

export interface AccountRecord {
  id: string;
  label: string;
  authMethod: AuthMethod;
  personalityId: string;
  language: string;
  proficiency: Proficiency;
  /** Null until the account is assigned to the shared target room. */
  roomUrl: string | null;
  isAI: boolean;
  hasSecret: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface AccountInput {
  label: string;
  authMethod: AuthMethod;
  personalityId: string;
  language: string;
  proficiency: Proficiency;
  isAI?: boolean;
  /** Authorization material. Stored encrypted, never returned by the API. */
  secret?: AccountSecretInput | null;
}

export interface AccountSecretInput {
  username?: string;
  cookie?: string;
  token?: string;
  /** Free-form authorized credential blob (already obtained by the operator). */
  payload?: string;
}

export interface AccountSecret {
  username?: string;
  cookie?: string;
  token?: string;
  payload?: string;
}

export type ConnectionState = 'unknown' | 'healthy' | 'degraded' | 'down';

export interface ConnectionHealth {
  state: ConnectionState;
  rttMs: number | null;
  lastHeartbeatAt: number | null;
  consecutiveFailures: number;
}

export interface SessionSnapshot {
  accountId: string;
  sessionId: string | null;
  /** Opaque isolation key for this account's cookie/storage partition. */
  contextId: string | null;
  status: AccountStatus;
  roomUrl: string | null;
  /** True when the session's room matches the shared target room. */
  roomMatchesTarget: boolean;
  health: ConnectionHealth;
  messagesSent: number;
  messagesReceived: number;
  lastActivityAt: number | null;
  lastError: string | null;
  startedAt: number | null;
  stoppedAt: number | null;
  reconnectAttempts: number;
}

export interface AccountView extends AccountRecord {
  session: SessionSnapshot;
  personalityName: string;
}

export interface RoomView {
  targetRoomUrl: string | null;
  configured: boolean;
  verified: boolean;
  violations: string[];
  connectedAccounts: number;
  assignedAccounts: number;
}

export interface DashboardStats {
  totalAccounts: number;
  configuredAccounts: number;
  connected: number;
  disconnected: number;
  paused: number;
  activeAI: number;
  errors: number;
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  id: number;
  ts: number;
  level: LogLevel;
  scope: string;
  accountId: string | null;
  message: string;
}

export type MessageKind = 'chat' | 'system';

export interface ChatMessage {
  id: string;
  roomUrl: string;
  accountId: string | null;
  authorLabel: string;
  isAI: boolean;
  content: string;
  createdAt: number;
  kind: MessageKind;
}

export interface DashboardState {
  room: RoomView;
  stats: DashboardStats;
  accounts: AccountView[];
  logs: LogEntry[];
  messages: ChatMessage[];
  integration: {
    mode: IntegrationMode;
    adapterId: string;
    adapterAvailable: boolean;
    note: string;
  };
  serverTime: number;
}

export type IntegrationMode = 'simulation' | 'free4talk';

export interface ActivityEvent {
  type:
    | 'snapshot'
    | 'account.created'
    | 'account.updated'
    | 'account.deleted'
    | 'session.status'
    | 'session.message'
    | 'room.updated'
    | 'log';
  ts: number;
  payload: unknown;
}