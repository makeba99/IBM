interface StatCardProps {
  label: string;
  value: number;
  hint?: string;
  tone?: 'default' | 'ok' | 'warn' | 'bad' | 'info';
}

const TONES: Record<NonNullable<StatCardProps['tone']>, string> = {
  default: 'stat',
  ok: 'stat stat-ok',
  warn: 'stat stat-warn',
  bad: 'stat stat-bad',
  info: 'stat stat-info',
};

export function StatCard({ label, value, hint, tone = 'default' }: StatCardProps) {
  return (
    <div className={TONES[tone]}>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
      {hint ? <div className="stat-hint">{hint}</div> : null}
    </div>
  );
}