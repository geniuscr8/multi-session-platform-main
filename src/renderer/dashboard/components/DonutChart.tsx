import type { Segment } from '../dashboardData.js';

interface DonutChartProps {
  segments: Segment[];
  size?: number;
  thickness?: number;
  centerValue?: number | string;
  centerLabel?: string;
}

/** Dependency-free SVG donut. Zero segments render an empty track. */
export function DonutChart({
  segments,
  size = 140,
  thickness = 14,
  centerValue,
  centerLabel,
}: DonutChartProps) {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;
  let offset = 0;
  const description = segments.map((s) => `${s.label}: ${s.value}`).join(', ');

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={description === '' ? 'No data' : description}
    >
      <circle
        cx={center}
        cy={center}
        r={radius}
        fill="none"
        stroke="var(--border)"
        stroke-width={thickness}
        opacity="0.55"
      />
      {total > 0
        ? segments
            .filter((segment) => segment.value > 0)
            .map((segment) => {
              const length = (segment.value / total) * circumference;
              const dash = `${length} ${circumference - length}`;
              const element = (
                <circle
                  key={segment.label}
                  cx={center}
                  cy={center}
                  r={radius}
                  fill="none"
                  stroke={segment.color}
                  stroke-width={thickness}
                  stroke-dasharray={dash}
                  stroke-dashoffset={-offset}
                  transform={`rotate(-90 ${center} ${center})`}
                />
              );
              offset += length;
              return element;
            })
        : null}
      {centerValue !== undefined ? (
        <text x="50%" y="48%" text-anchor="middle" class="donut-value">
          {centerValue}
        </text>
      ) : null}
      {centerLabel !== undefined ? (
        <text x="50%" y="62%" text-anchor="middle" class="donut-label">
          {centerLabel}
        </text>
      ) : null}
    </svg>
  );
}

export function ChartLegend({ segments }: { segments: Segment[] }) {
  return (
    <ul class="legend">
      {segments.map((segment) => (
        <li key={segment.label}>
          <span class="legend-dot" style={{ background: segment.color }} aria-hidden="true" />
          <span>{segment.label}</span>
          <span class="legend-value">{segment.value}</span>
        </li>
      ))}
    </ul>
  );
}
