import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { DashboardState } from '../types';

export interface DashboardController {
  state: DashboardState | null;
  connected: boolean;
  error: string | null;
  busy: boolean;
  refresh: () => Promise<void>;
  run: (action: () => Promise<unknown>, successMessage?: string) => Promise<boolean>;
  clearError: () => void;
}

/**
 * Loads the dashboard snapshot over HTTP and keeps it live over WebSocket.
 * Any non-snapshot event triggers a short debounced refetch so the UI always
 * reflects server truth (the server never trusts client-side state).
 */
export function useDashboard(): DashboardController {
  const [state, setState] = useState<DashboardState | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const refreshTimer = useRef<number | null>(null);
  const mounted = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const next = await api.state();
      if (mounted.current) setState(next);
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current !== null) return;
    refreshTimer.current = window.setTimeout(() => {
      refreshTimer.current = null;
      void refresh();
    }, 250);
  }, [refresh]);

  useEffect(() => {
    mounted.current = true;
    void refresh();

    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempts = 0;
    let closed = false;

    const connect = () => {
      if (closed) return;
      socket = new WebSocket(`${protocol}://${window.location.host}/ws`);

      socket.onopen = () => {
        attempts = 0;
        setConnected(true);
      };

      socket.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data as string) as { type?: string; payload?: unknown };
          if (parsed.type === 'snapshot') {
            if (mounted.current) setState(parsed.payload as DashboardState);
            return;
          }
          if (parsed.type === 'pong') return;
          scheduleRefresh();
        } catch {
          /* ignore malformed frames */
        }
      };

      socket.onclose = () => {
        setConnected(false);
        if (closed) return;
        attempts += 1;
        const delay = Math.min(5000, 500 * attempts);
        reconnectTimer = window.setTimeout(connect, delay);
      };

      socket.onerror = () => {
        socket?.close();
      };
    };

    connect();

    return () => {
      closed = true;
      mounted.current = false;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current);
      socket?.close();
    };
  }, [refresh, scheduleRefresh]);

  const run = useCallback(
    async (action: () => Promise<unknown>, successMessage?: string) => {
      setBusy(true);
      setError(null);
      try {
        await action();
        await refresh();
        if (successMessage) setError(null);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  const clearError = useCallback(() => setError(null), []);

  return { state, connected, error, busy, refresh, run, clearError };
}