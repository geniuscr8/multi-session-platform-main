import type { Segment } from '../dashboardData.js';

/** Dependency-free horizontal bar chart. */
export function BarChart({ segments }: { segments: Segment[] }) {
  if (segments.length === 0) return <p class="muted">No data yet.</p>;
  const max = Math.max(1, ...segments.map((segment) => segment.value));
  return (
    <div class="bars">
      {segments.map((segment) => (
        <div class="bar-row" key={segment.label}>
          <span class="bar-label" title={segment.label}>
            {segment.label}
          </span>
          <div class="bar-track">
            <div
              class="bar-fill"
              style={{ width: `${(segment.value / max) * 100}%`, background: segment.color }}
            />
          </div>
          <span class="bar-value">{segment.value}</span>
        </div>
      ))}
    </div>
  );
}
