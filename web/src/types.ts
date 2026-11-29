export type AuthMethod = 'session_cookie' | 'oauth_token' | 'device_code' | 'manual_import';
export type Proficiency = 'native' | 'fluent' | 'conversational' | 'basic';
export type AccountStatus =
  | 'unconfigured'
  | 'configured'
  | 'connecting'
  | 'connected'
  | 'paused'
  | 'disconnected'
  | 'error'
  | 'stopped';

export interface ConnectionHealth {
  state: 'unknown' | 'healthy' | 'degraded' | 'down';
  rttMs: number | null;
  lastHeartbeatAt: number | null;
  consecutiveFailures: number;
}

export interface SessionSnapshot {
  accountId: string;
  sessionId: string | null;
  contextId: string | null;
  status: AccountStatus;
  roomUrl: string | null;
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

export interface AccountView {
  id: string;
  label: string;
  authMethod: AuthMethod;
  personalityId: string;
  personalityName: string;
  language: string;
  proficiency: Proficiency;
  roomUrl: string | null;
  isAI: boolean;
  hasSecret: boolean;
  createdAt: number;
  updatedAt: number;
  session: SessionSnapshot;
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

export interface LogEntry {
  id: number;
  ts: number;
  level: 'debug' | 'info' | 'warn' | 'error';
  scope: string;
  accountId: string | null;
  message: string;
}

export interface ChatMessage {
  id: string;
  roomUrl: string;
  accountId: string | null;
  authorLabel: string;
  isAI: boolean;
  content: string;
  createdAt: number;
  kind: 'chat' | 'system';
}

export interface IntegrationInfo {
  mode: 'simulation' | 'free4talk';
  adapterId: string;
  adapterAvailable: boolean;
  note: string;
}

export interface DashboardState {
  room: RoomView;
  stats: DashboardStats;
  accounts: AccountView[];
  logs: LogEntry[];
  messages: ChatMessage[];
  integration: IntegrationInfo;
  serverTime: number;
}

export interface Personality {
  id: string;
  name: string;
  style: string;
  description: string;
  languages: Record<string, number>;
  behavior: {
    maxMessagesPerMinute: number;
    initiative: number;
    verbosity: 'terse' | 'balanced' | 'verbose';
    formality: 'casual' | 'neutral' | 'formal';
    emoji: boolean;
    topics: string[];
  };
  signature: string[];
}

export interface AccountDraft {
  label: string;
  authMethod: AuthMethod;
  personalityId: string;
  language: string;
  proficiency: Proficiency;
  isAI: boolean;
  secret: {
    username?: string;
    cookie?: string;
    token?: string;
    payload?: string;
  };
}