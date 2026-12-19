import type { ComponentChildren } from 'preact';

interface StatCardProps {
  label: string;
  value: number | string;
  hint?: string;
  icon?: ComponentChildren;
}

export function StatCard({ label, value, hint, icon }: StatCardProps) {
  return (
    <article class="stat-card">
      {icon !== undefined ? (
        <span class="stat-icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <div>
        <p class="stat-value">{value}</p>
        <p class="stat-label">{label}</p>
        {hint !== undefined ? <p class="stat-hint">{hint}</p> : null}
      </div>
    </article>
  );
}
