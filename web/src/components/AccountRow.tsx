import type { AccountView } from '../types';
import { AUTH_METHOD_LABELS, LANGUAGE_LABELS, PROFICIENCY_LABELS, timeAgo } from '../utils';
import { HealthDot, StatusPill } from './StatusPill';

interface AccountRowProps {
  account: AccountView;
  busy: boolean;
  simulation: boolean;
  onStart: () => void;
  onStop: () => void;
  onPause: () => void;
  onRecover: () => void;
  onAssign: () => void;
  onSimulateDrop: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function AccountRow({
  account,
  busy,
  simulation,
  onStart,
  onStop,
  onPause,
  onRecover,
  onAssign,
  onSimulateDrop,
  onEdit,
  onDelete,
}: AccountRowProps) {
  const s = account.session;
  const running = s.status === 'connected' || s.status === 'connecting';
  const paused = s.status === 'paused';

  return (
    <div className="account-row">
      <div className="account-main">
        <div className="account-title">
          <HealthDot health={s.health} />
          <strong>{account.label}</strong>
          <StatusPill status={s.status} />
          {account.isAI ? <span className="tag tag-ai">AI</span> : <span className="tag">human</span>}
          {!account.hasSecret ? <span className="tag tag-warn">no credentials</span> : null}
          {s.roomUrl && !s.roomMatchesTarget ? <span className="tag tag-warn">wrong room</span> : null}
        </div>

        <div className="account-sub">
          <span>
            {account.personalityName} · {LANGUAGE_LABELS[account.language] ?? account.language} (
            {PROFICIENCY_LABELS[account.proficiency] ?? account.proficiency})
          </span>
          <span>{AUTH_METHOD_LABELS[account.authMethod] ?? account.authMethod}</span>
          <span className="mono">ctx {s.contextId ?? '—'}</span>
        </div>

        <div className="account-metrics">
          <span>sent {s.messagesSent}</span>
          <span>recv {s.messagesReceived}</span>
          <span>rtt {s.health.rttMs === null ? '—' : `${s.health.rttMs}ms`}</span>
          <span>active {timeAgo(s.lastActivityAt)}</span>
          {s.reconnectAttempts > 0 ? <span>retries {s.reconnectAttempts}</span> : null}
        </div>

        {s.lastError ? <p className="account-error">{s.lastError}</p> : null}
      </div>

      <div className="account-actions">
        <button className="btn btn-sm btn-primary" disabled={busy || running} onClick={onStart}>
          Start
        </button>
        <button className="btn btn-sm" disabled={busy || (!running && !paused)} onClick={onStop}>
          Stop
        </button>
        <button className="btn btn-sm" disabled={busy || (!running && !paused)} onClick={onPause}>
          {paused ? 'Resume' : 'Pause'}
        </button>
        <button className="btn btn-sm" disabled={busy || running} onClick={onRecover}>
          Recover
        </button>
        <button className="btn btn-sm" disabled={busy} onClick={onAssign} title="Assign to the shared target room">
          Assign
        </button>
        {simulation ? (
          <button className="btn btn-sm" disabled={busy || !running} onClick={onSimulateDrop} title="Simulate a transport drop">
            Drop
          </button>
        ) : null}
        <button className="btn btn-sm btn-ghost" disabled={busy} onClick={onEdit}>
          Edit
        </button>
        <button className="btn btn-sm btn-danger" disabled={busy} onClick={onDelete}>
          Delete
        </button>
      </div>
    </div>
  );
}