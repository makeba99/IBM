import type { AccountDraft, DashboardState, Personality } from './types';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
      ...init?.headers,
    },
  });
  const text = await res.text();
  const data = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) {
    const message =
      (data as { error?: string } | null)?.error ?? `request failed with status ${res.status}`;
    throw new ApiError(message, res.status);
  }
  return data as T;
}

export const api = {
  state: () => request<DashboardState>('/api/state'),
  personalities: () => request<Personality[]>('/api/personalities'),
  createAccount: (draft: AccountDraft) =>
    request<{ account: unknown }>('/api/accounts', { method: 'POST', body: JSON.stringify(draft) }),
  updateAccount: (id: string, draft: Partial<AccountDraft>) =>
    request<{ account: unknown }>(`/api/accounts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(draft),
    }),
  deleteAccount: (id: string) => request<{ ok: boolean }>(`/api/accounts/${id}`, { method: 'DELETE' }),
  setRoom: (url: string | null) =>
    request<DashboardState>('/api/room', { method: 'PUT', body: JSON.stringify({ url }) }),
  assignAll: () => request<DashboardState>('/api/room/assign', { method: 'POST', body: '{}' }),
  assignOne: (accountId: string) =>
    request<DashboardState>('/api/room/assign', {
      method: 'POST',
      body: JSON.stringify({ accountId }),
    }),
  startAll: () => request<DashboardState>('/api/sessions/start-all', { method: 'POST' }),
  stopAll: () => request<DashboardState>('/api/sessions/stop-all', { method: 'POST' }),
  pauseAll: () => request<DashboardState>('/api/sessions/pause-all', { method: 'POST' }),
  startOne: (id: string) => request<DashboardState>(`/api/sessions/${id}/start`, { method: 'POST' }),
  stopOne: (id: string) => request<DashboardState>(`/api/sessions/${id}/stop`, { method: 'POST' }),
  pauseOne: (id: string) => request<DashboardState>(`/api/sessions/${id}/pause`, { method: 'POST' }),
  recoverOne: (id: string) => request<DashboardState>(`/api/sessions/${id}/recover`, { method: 'POST' }),
  simulateDrop: (id: string) =>
    request<DashboardState>(`/api/sessions/${id}/simulate-drop`, { method: 'POST' }),
  clearMessages: () => request<DashboardState>('/api/messages', { method: 'DELETE' }),
};