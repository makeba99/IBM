import type {
  AdapterConnection,
  ConnectParams,
  Free4TalkAdapter,
} from './types.js';
import { IntegrationUnavailableError } from './types.js';

/**
 * Real Free4Talk integration placeholder.
 *
 * Free4Talk does not publish a public API for programmatic room access, and
 * automating a logged-in browser session would have to defeat CAPTCHA and
 * other anti-automation controls. That is out of scope and prohibited here.
 *
 * This adapter therefore reports itself as unavailable and refuses to connect.
 * It never returns a confirmed ack, so the dashboard can never show an account
 * as "connected" to the real platform on the basis of this adapter.
 */
export const FREE4TALK_INTEGRATION_NOTE = [
  'Direct Free4Talk integration is not implemented.',
  'Free4Talk exposes no public/documented API for joining a room programmatically.',
  'Automating an authenticated browser session would require bypassing CAPTCHA and anti-automation controls, which this application does not do.',
  'Use the private multi-account simulation (F4T_INTEGRATION_MODE=simulation) to exercise the full management layer.',
  'A production integration must be built on an explicitly authorized, officially supported access path.',
].join(' ');

export class Free4TalkHttpAdapter implements Free4TalkAdapter {
  readonly id = 'free4talk-http';
  readonly available = false;
  readonly description = FREE4TALK_INTEGRATION_NOTE;

  async connect(_params: ConnectParams): Promise<AdapterConnection> {
    throw new IntegrationUnavailableError(FREE4TALK_INTEGRATION_NOTE);
  }
}