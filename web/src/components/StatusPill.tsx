import type { AccountStatus, ConnectionHealth } from '../types';

const STATUS_STYLES: Record<AccountStatus, { label: string; className: string }> = {
  connected: { label: 'Connected', className: 'pill pill-ok' },
  connecting: { label: 'Connecting', className: 'pill pill-warn pill-pulse' },
  paused: { label: 'Paused', className: 'pill pill-info' },
  disconnected: { label: 'Disconnected', className: 'pill pill-warn' },
  error: { label: 'Error', className: 'pill pill-bad' },
  configured: { label: 'Configured', className: 'pill pill-idle' },
  unconfigured: { label: 'No credentials', className: 'pill pill-idle' },
  stopped: { label: 'Stopped', className: 'pill pill-idle' },
};

const HEALTH_COLORS: Record<ConnectionHealth['state'], string> = {
  healthy: 'dot dot-ok',
  degraded: 'dot dot-warn',
  down: 'dot dot-bad',
  unknown: 'dot dot-idle',
};

export function StatusPill({ status }: { status: AccountStatus }) {
  const style = STATUS_STYLES[status];
  return <span className={style.className}>{style.label}</span>;
}

export function HealthDot({ health }: { health: ConnectionHealth }) {
  const title = `connection: ${health.state}${
    health.rttMs === null ? '' : ` · ${health.rttMs}ms`
  }${health.consecutiveFailures ? ` · ${health.consecutiveFailures} failed checks` : ''}`;
  return <span className={HEALTH_COLORS[health.state]} title={title} aria-label={title} />;
}