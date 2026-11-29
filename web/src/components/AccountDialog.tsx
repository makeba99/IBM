import { useEffect, useState } from 'react';
import type { AccountDraft, AccountView, AuthMethod, Personality, Proficiency } from '../types';
import { AUTH_METHOD_LABELS, LANGUAGE_LABELS, PROFICIENCY_LABELS } from '../utils';

interface AccountDialogProps {
  open: boolean;
  account: AccountView | null;
  personalities: Personality[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (draft: AccountDraft) => void;
}

const AUTH_METHODS: AuthMethod[] = ['session_cookie', 'oauth_token', 'device_code', 'manual_import'];
const PROFICIENCIES: Proficiency[] = ['native', 'fluent', 'conversational', 'basic'];
const LANGUAGES = Object.keys(LANGUAGE_LABELS);

const EMPTY: AccountDraft = {
  label: '',
  authMethod: 'session_cookie',
  personalityId: 'nova',
  language: 'en',
  proficiency: 'fluent',
  isAI: true,
  secret: { cookie: '' },
};

export function AccountDialog({ open, account, personalities, busy, onClose, onSubmit }: AccountDialogProps) {
  const [draft, setDraft] = useState<AccountDraft>(EMPTY);

  useEffect(() => {
    if (!open) return;
    if (account) {
      setDraft({
        label: account.label,
        authMethod: account.authMethod,
        personalityId: account.personalityId,
        language: account.language,
        proficiency: account.proficiency,
        isAI: account.isAI,
        secret: {},
      });
    } else {
      setDraft({ ...EMPTY, secret: { cookie: '' } });
    }
  }, [open, account]);

  if (!open) return null;

  const submit = () => {
    const secret = Object.fromEntries(
      Object.entries(draft.secret).filter(([, value]) => (value ?? '').trim() !== ''),
    );
    onSubmit({ ...draft, label: draft.label.trim(), secret });
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={account ? 'Edit account' : 'Add account'}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="panel-head">
          <h2>{account ? `Edit ${account.label}` : 'Add authorized account'}</h2>
          <button className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
        </header>

        <div className="form-grid">
          <label className="field">
            <span>Account identifier</span>
            <input
              className="input"
              value={draft.label}
              autoFocus
              placeholder="e.g. Nova (main)"
              onChange={(e) => setDraft({ ...draft, label: e.target.value })}
            />
          </label>

          <label className="field">
            <span>Authentication method</span>
            <select
              className="input"
              value={draft.authMethod}
              onChange={(e) => setDraft({ ...draft, authMethod: e.target.value as AuthMethod })}
            >
              {AUTH_METHODS.map((m) => (
                <option key={m} value={m}>
                  {AUTH_METHOD_LABELS[m]}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Personality</span>
            <select
              className="input"
              value={draft.personalityId}
              onChange={(e) => setDraft({ ...draft, personalityId: e.target.value })}
            >
              {personalities.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {p.style}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Language</span>
            <select
              className="input"
              value={draft.language}
              onChange={(e) => setDraft({ ...draft, language: e.target.value })}
            >
              {LANGUAGES.map((code) => (
                <option key={code} value={code}>
                  {LANGUAGE_LABELS[code]} ({code})
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Language proficiency</span>
            <select
              className="input"
              value={draft.proficiency}
              onChange={(e) => setDraft({ ...draft, proficiency: e.target.value as Proficiency })}
            >
              {PROFICIENCIES.map((p) => (
                <option key={p} value={p}>
                  {PROFICIENCY_LABELS[p]}
                </option>
              ))}
            </select>
          </label>

          <label className="field field-inline">
            <input
              type="checkbox"
              checked={draft.isAI}
              onChange={(e) => setDraft({ ...draft, isAI: e.target.checked })}
            />
            <span>AI participant (clearly labelled as AI in the room)</span>
          </label>
        </div>

        <fieldset className="secret-block">
          <legend>Authorized credentials (stored encrypted, never returned)</legend>
          <div className="form-grid">
            <label className="field">
              <span>Cookie</span>
              <input
                className="input"
                value={draft.secret.cookie ?? ''}
                placeholder="session=…"
                onChange={(e) => setDraft({ ...draft, secret: { ...draft.secret, cookie: e.target.value } })}
              />
            </label>
            <label className="field">
              <span>Token</span>
              <input
                className="input"
                value={draft.secret.token ?? ''}
                placeholder="oauth token / device code"
                onChange={(e) => setDraft({ ...draft, secret: { ...draft.secret, token: e.target.value } })}
              />
            </label>
            <label className="field">
              <span>Username (optional)</span>
              <input
                className="input"
                value={draft.secret.username ?? ''}
                onChange={(e) => setDraft({ ...draft, secret: { ...draft.secret, username: e.target.value } })}
              />
            </label>
          </div>
          {account?.hasSecret ? (
            <p className="muted small">Existing credentials are kept unless you provide new ones.</p>
          ) : null}
        </fieldset>

        <footer className="modal-actions">
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy || draft.label.trim() === ''} onClick={submit}>
            {account ? 'Save changes' : 'Add account'}
          </button>
        </footer>
      </div>
    </div>
  );
}