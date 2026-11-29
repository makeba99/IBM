import type { LogEntry } from '../types';
import { clockTime } from '../utils';

const LEVEL_CLASS: Record<LogEntry['level'], string> = {
  debug: 'log-debug',
  info: 'log-info',
  warn: 'log-warn',
  error: 'log-error',
};

export function ActivityLog({ logs }: { logs: LogEntry[] }) {
  return (
    <section className="panel panel-fill">
      <header className="panel-head">
        <div>
          <h2>Activity log</h2>
          <p className="muted">Connection, assignment and error events.</p>
        </div>
      </header>
      <div className="log">
        {logs.length === 0 ? (
          <p className="empty">No activity recorded yet.</p>
        ) : (
          [...logs].reverse().map((entry) => (
            <div key={entry.id} className={`log-row ${LEVEL_CLASS[entry.level]}`}>
              <span className="log-time">{clockTime(entry.ts)}</span>
              <span className="log-scope">{entry.scope}</span>
              <span className="log-message">{entry.message}</span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}