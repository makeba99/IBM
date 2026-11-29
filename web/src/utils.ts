export function timeAgo(ts: number | null): string {
  if (ts === null) return '—';
  const diff = Date.now() - ts;
  if (diff < 5000) return 'just now';
  if (diff < 60_000) return `${Math.floor(diff / 1000)}s ago`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

export function clockTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export const AUTH_METHOD_LABELS: Record<string, string> = {
  session_cookie: 'Session cookie',
  oauth_token: 'OAuth token',
  device_code: 'Device code',
  manual_import: 'Manual import',
};

export const PROFICIENCY_LABELS: Record<string, string> = {
  native: 'Native',
  fluent: 'Fluent',
  conversational: 'Conversational',
  basic: 'Basic',
};

export const LANGUAGE_LABELS: Record<string, string> = {
  en: 'English',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  pt: 'Portuguese',
  hi: 'Hindi',
  zh: 'Chinese',
};