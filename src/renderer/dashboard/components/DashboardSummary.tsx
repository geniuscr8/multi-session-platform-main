import { AppWindow, FolderOpen, Pin, Users } from 'lucide-preact';
import type { Account, Group } from '../../../shared/types.js';
import { groupSegments, healthSegments } from '../dashboardData.js';
import { BarChart } from './BarChart.js';
import { ChartLegend, DonutChart } from './DonutChart.js';
import { StatCard } from './StatCard.js';

interface DashboardSummaryProps {
  accounts: Account[];
  groups: Group[];
  openSessions: number;
}

export function DashboardSummary({ accounts, groups, openSessions }: DashboardSummaryProps) {
  const pinned = accounts.filter((account) => account.pinned).length;
  const health = healthSegments(accounts);
  const byGroup = groupSegments(accounts, groups);

  return (
    <section class="overview" aria-label="Overview">
      <div class="overview-stats">
        <StatCard icon={<Users size={15} />} label="Accounts" value={accounts.length} />
        <StatCard icon={<AppWindow size={15} />} label="Open sessions" value={openSessions} />
        <StatCard icon={<Pin size={15} />} label="Pinned" value={pinned} />
        <StatCard icon={<FolderOpen size={15} />} label="Groups" value={groups.length} />
      </div>
      <div class="overview-block">
        <h2 class="panel-title">Session health</h2>
        <div class="donut-wrap">
          <DonutChart
            segments={health}
            size={104}
            thickness={12}
            centerValue={accounts.length}
            centerLabel="accounts"
          />
          {health.length > 0 ? <ChartLegend segments={health} /> : <p class="muted">No data yet.</p>}
        </div>
      </div>
      <div class="overview-block">
        <h2 class="panel-title">Accounts by group</h2>
        <BarChart segments={byGroup} />
      </div>
    </section>
  );
}
