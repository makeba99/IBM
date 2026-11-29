import type { ChatMessage } from '../types';
import { clockTime } from '../utils';

interface TranscriptProps {
  messages: ChatMessage[];
  onClear: () => void;
}

export function Transcript({ messages, onClear }: TranscriptProps) {
  return (
    <section className="panel panel-fill">
      <header className="panel-head">
        <div>
          <h2>Room transcript</h2>
          <p className="muted">Messages are only recorded after the room hub confirms delivery.</p>
        </div>
        <button className="btn btn-sm btn-ghost" onClick={onClear} disabled={messages.length === 0}>
          Clear
        </button>
      </header>

      <div className="transcript">
        {messages.length === 0 ? (
          <p className="empty">No messages yet. Start a session to see room activity.</p>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={`msg ${m.accountId ? '' : 'msg-ambient'}`}>
              <div className="msg-head">
                <span className="msg-author">{m.authorLabel}</span>
                {m.isAI ? <span className="tag tag-ai">AI</span> : null}
                {!m.accountId ? <span className="tag">simulated guest</span> : null}
                <span className="msg-time">{clockTime(m.createdAt)}</span>
              </div>
              <div className="msg-body">{m.content}</div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}