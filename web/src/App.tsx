import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api';
import { useDashboard } from './hooks/useDashboard';
import type { AccountDraft, AccountView, Personality } from './types';
import { AccountDialog } from './components/AccountDialog';
import { AccountRow } from './components/AccountRow';
import { ActivityLog } from './components/ActivityLog';
import { RoomPanel } from './components/RoomPanel';
import { StatCard } from './components/StatCard';
import { Transcript } from './components/Transcript';

export default function App() {
  const { state, connected, error, busy, run, clearError } = useDashboard();
  const [personalities, setPersonalities] = useState<Personality[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<AccountView | null>(null);

  useEffect(() => {
    api
      .personalities()
      .then(setPersonalities)
      .catch(() => setPersonalities([]));
  }, []);

  const openAdd = useCallback(() => {
    setEditing(null);
    setDialogOpen(true);
  }, []);

  const openEdit = useCallback((account: AccountView) => {
    setEditing(account);
    setDialogOpen(true);
  }, []);

  const submitAccount = useCallback(
    async (draft: AccountDraft) => {
      const ok = editing
        ? await run(() => api.updateAccount(editing.id, draft))
        : await run(() => api.createAccount(draft));
      if (ok) {
        setDialogOpen(false);
        setEditing(null);
      }
    },
    [editing, run],
  );

  const stats = state?.stats;
  const simulation = state?.integration.mode === 'simulation';
  const adapterAvailable = state?.integration.adapterAvailable ?? false;

  const integrationBanner = useMemo(() => {
    if (!state) return null;
    if (!adapterAvailable) {
      return {
        tone: 'banner-bad',
        title: 'Real Free4Talk adapter unavailable',
        body: state.integration.note,
      };
    }
    return {
      tone: 'banner-info',
      title: 'Private multi-account simulation active',
      body: `${state.integration.note} Sessions marked “connected” are confirmed by the local room hub only.`,
    };
  }, [state, adapterAvailable]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">F4T</span>
          <div>
            <h1>Multi-Account Same-Room Manager</h1>
            <p className="muted">Isolated account sessions · one shared room · independent AI personalities</p>
          </div>
        </div>
        <div className="topbar-right">
          <span className={connected ? 'pill pill-ok' : 'pill pill-warn'}>
            {connected ? 'Live' : 'Reconnecting'}
          </span>
          <span className="pill pill-idle">adapter: {state?.integration.adapterId ?? '…'}</span>
          <button className="btn btn-primary" onClick={openAdd}>
            Add Account
          </button>
        </div>
      </header>

      {error ? (
        <div className="banner banner-bad">
          <span>{error}</span>
          <button className="btn btn-sm btn-ghost" onClick={clearError}>
            Dismiss
          </button>
        </div>
      ) : null}

      {integrationBanner ? (
        <div className={`banner ${integrationBanner.tone}`}>
          <div>
            <strong>{integrationBanner.title}</strong>
            <p>{integrationBanner.body}</p>
          </div>
        </div>
      ) : null}

      {!state ? (
        <div className="loading">Loading dashboard…</div>
      ) : (
        <>
          <section className="stats">
            <StatCard label="Configured accounts" value={stats?.configuredAccounts ?? 0} hint={`${stats?.totalAccounts ?? 0} total`} />
            <StatCard label="Connected" value={stats?.connected ?? 0} tone="ok" hint={`room: ${state.room.connectedAccounts}`} />
            <StatCard label="Disconnected" value={stats?.disconnected ?? 0} tone={stats?.disconnected ? 'warn' : 'default'} />
            <StatCard label="Active AI" value={stats?.activeAI ?? 0} tone="info" hint="clearly labelled in room" />
            <StatCard label="Session errors" value={stats?.errors ?? 0} tone={stats?.errors ? 'bad' : 'default'} />
            <StatCard label="Paused" value={stats?.paused ?? 0} />
          </section>

          <div className="layout">
            <div className="column">
              <RoomPanel
                room={state.room}
                busy={busy}
                onSave={(url) => void run(() => api.setRoom(url))}
                onAssignAll={() => void run(() => api.assignAll())}
              />

              <section className="panel">
                <header className="panel-head">
                  <div>
                    <h2>Session controls</h2>
                    <p className="muted">Bulk actions apply to every configured account.</p>
                  </div>
                  <div className="controls">
                    <button className="btn btn-primary" disabled={busy} onClick={() => void run(() => api.startAll())}>
                      Start All
                    </button>
                    <button className="btn" disabled={busy} onClick={() => void run(() => api.pauseAll())}>
                      Pause All
                    </button>
                    <button className="btn btn-danger" disabled={busy} onClick={() => void run(() => api.stopAll())}>
                      Stop All
                    </button>
                  </div>
                </header>

                <div className="accounts">
                  {state.accounts.length === 0 ? (
                    <div className="empty-state">
                      <p>No accounts configured yet.</p>
                      <button className="btn btn-primary" onClick={openAdd}>
                        Add your first account
                      </button>
                    </div>
                  ) : (
                    state.accounts.map((account) => (
                      <AccountRow
                        key={account.id}
                        account={account}
                        busy={busy}
                        simulation={Boolean(simulation)}
                        onStart={() => void run(() => api.startOne(account.id))}
                        onStop={() => void run(() => api.stopOne(account.id))}
                        onPause={() => void run(() => api.pauseOne(account.id))}
                        onRecover={() => void run(() => api.recoverOne(account.id))}
                        onAssign={() => void run(() => api.assignOne(account.id))}
                        onSimulateDrop={() => void run(() => api.simulateDrop(account.id))}
                        onEdit={() => openEdit(account)}
                        onDelete={() => {
                          if (window.confirm(`Delete account "${account.label}"? This cannot be undone.`)) {
                            void run(() => api.deleteAccount(account.id));
                          }
                        }}
                      />
                    ))
                  )}
                </div>
              </section>
            </div>

            <div className="column column-side">
              <Transcript messages={state.messages} onClear={() => void run(() => api.clearMessages())} />
              <ActivityLog logs={state.logs} />
            </div>
          </div>
        </>
      )}

      <AccountDialog
        open={dialogOpen}
        account={editing}
        personalities={personalities}
        busy={busy}
        onClose={() => {
          setDialogOpen(false);
          setEditing(null);
        }}
        onSubmit={(draft) => void submitAccount(draft)}
      />
    </div>
  );
}