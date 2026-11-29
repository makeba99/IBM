import type { AccountSecret } from '../types.js';

/**
 * Adapter contract.
 *
 * A connection is only "confirmed" when the adapter returns an ack with
 * `confirmed: true` *after* the remote side accepted the join. Callers must
 * never mark a session connected on the basis of a resolved promise alone.
 */

/** Per-account isolation context: cookies and storage never leave this object. */
export interface SessionContext {
  readonly contextId: string;
  readonly cookieJar: Map<string, string>;
  readonly storage: Map<string, string>;
}

export interface ConnectionAck {
  confirmed: boolean;
  roomUrl: string;
  memberId: string;
  serverTime: number;
  detail?: string;
}

export interface ConnectionHealthResult {
  ok: boolean;
  rttMs: number | null;
  detail?: string;
}

export interface AdapterMessage {
  id: string;
  roomUrl: string;
  authorId: string;
  /** Owning account id, or null for simulated bystanders. */
  accountId: string | null;
  authorLabel: string;
  isAI: boolean;
  content: string;
  createdAt: number;
}

export interface AdapterConnection {
  readonly accountId: string;
  readonly contextId: string;
  /** The private cookie/storage partition for this account. */
  readonly context: SessionContext;
  readonly ack: ConnectionAck;
  /** Returns the delivered message when the adapter exposes one (used for the transcript). */
  send(text: string): Promise<AdapterMessage | null>;
  health(): Promise<ConnectionHealthResult>;
  close(): Promise<void>;
  onMessage(handler: (message: AdapterMessage) => void): () => void;
}

export interface ConnectParams {
  accountId: string;
  label: string;
  roomUrl: string;
  secret: AccountSecret | null;
  context: SessionContext;
  isAI: boolean;
}

export interface Free4TalkAdapter {
  readonly id: string;
  readonly available: boolean;
  readonly description: string;
  connect(params: ConnectParams): Promise<AdapterConnection>;
}

/** Thrown when the real platform integration cannot be performed. */
export class IntegrationUnavailableError extends Error {
  readonly code = 'INTEGRATION_UNAVAILABLE';
  constructor(message: string) {
    super(message);
    this.name = 'IntegrationUnavailableError';
  }
}

export function createSessionContext(contextId: string): SessionContext {
  return {
    contextId,
    cookieJar: new Map<string, string>(),
    storage: new Map<string, string>(),
  };
}