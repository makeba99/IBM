import { useEffect, useState } from 'react';
import type { RoomView } from '../types';

interface RoomPanelProps {
  room: RoomView;
  busy: boolean;
  onSave: (url: string | null) => void;
  onAssignAll: () => void;
}

export function RoomPanel({ room, busy, onSave, onAssignAll }: RoomPanelProps) {
  const [draft, setDraft] = useState(room.targetRoomUrl ?? '');

  useEffect(() => {
    setDraft(room.targetRoomUrl ?? '');
  }, [room.targetRoomUrl]);

  const dirty = draft.trim() !== (room.targetRoomUrl ?? '');

  return (
    <section className="panel">
      <header className="panel-head">
        <div>
          <h2>Shared room</h2>
          <p className="muted">One target room for every account. Accounts are never split across rooms.</p>
        </div>
        <span className={room.verified ? 'pill pill-ok' : 'pill pill-warn'}>
          {room.verified ? 'Verified same room' : 'Not verified'}
        </span>
      </header>

      <div className="room-row">
        <input
          className="input grow"
          value={draft}
          placeholder="https://free4talk.com/room/your-room"
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button
          className="btn btn-primary"
          disabled={busy || !dirty}
          onClick={() => onSave(draft.trim() === '' ? null : draft.trim())}
        >
          Save target
        </button>
        <button className="btn" disabled={busy || !room.configured} onClick={onAssignAll}>
          Assign all accounts
        </button>
      </div>

      <div className="room-meta">
        <span>
          Connected accounts: <strong>{room.connectedAccounts}</strong>
        </span>
        <span>
          Assigned: <strong>{room.assignedAccounts}</strong>
        </span>
        <span>
          Target:{' '}
          <strong className="mono">{room.targetRoomUrl ?? 'not set'}</strong>
        </span>
      </div>

      {room.violations.length > 0 ? (
        <ul className="violations">
          {room.violations.map((v) => (
            <li key={v}>{v}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}