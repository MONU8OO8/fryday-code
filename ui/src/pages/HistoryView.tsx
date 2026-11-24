/**
 * History: finished tasks, newest first, a page at a time, with search and a filter for the
 * bugs the team filed itself; then where tokens and agent time went by stage and by project.
 */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, CircleSlash, PackageCheck, Rocket, Search } from 'lucide-react';
import clsx from 'clsx';
import { useOverviewPages } from '../data/queries';
import { ago, fixedTimes } from '../plain';
import { fmtTokens } from '../agents';
import { taskPath } from '../shell/nav';
import CostAnalytics from '../components/CostAnalytics';
import type { OverviewItem } from '../storyTypes';
import { Alert, Badge, Button, EmptyState, PageHeader, Segmented, SkeletonRows, controlClass } from '../ui';

const ENDING = {
  live: { icon: Rocket, label: 'Live on staging', cls: 'text-ok' },
  on_staging: { icon: CheckCircle2, label: 'On staging', cls: 'text-ok' },
  handed_over: { icon: PackageCheck, label: 'Handed over', cls: 'text-info' },
  stopped: { icon: CircleSlash, label: 'Stopped', cls: 'text-muted' },
} as const;

function Row({ t }: { t: OverviewItem }) {
  const end = ENDING[t.journey.finished ?? (t.state === 'failed' ? 'stopped' : 'on_staging')];
  const Icon = end.icon;
  return (
    <li>
      <Link to={taskPath(t.id)} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2">
        <Icon aria-label={end.label} className={clsx('h-5 w-5 flex-shrink-0', end.cls)} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-fg">{t.title}</span>
          <span className="block truncate text-xs text-muted">
            <span className="font-mono">{t.id}</span> · {t.line}{t.projectName ? ` · ${t.projectName}` : ''}{t.journey.sendbacks ? ` · ${fixedTimes(t.journey.sendbacks)}` : ''}
          </span>
        </span>
        {t.board?.bug && <Badge tone="bad">bug</Badge>}
        <span className="hidden text-right text-xs text-muted sm:block">{fmtTokens(t.usedTokens)} tokens<br />{ago(t.updatedAt)}</span>
      </Link>
    </li>
  );
}

export default function HistoryView() {
  const [q, setQ] = useState('');
  const [origin, setOrigin] = useState<'all' | 'owner' | 'bug'>('all');
  const pages = useOverviewPages({ q: q.trim() || undefined, origin: origin === 'all' ? undefined : origin });
  // Finished as the rest of the app says it (its group), which includes one on staging that only waits for a deploy.
  const done = (pages.data?.pages ?? []).flatMap((p) => p.tasks).filter((t) => t.group === 'done');

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 md:p-6">
      <section className="space-y-3">
        <PageHeader title="History" subtitle="Every finished task, newest first." />
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-[12rem] flex-1">
            <span className="sr-only">Search finished tasks</span>
            <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by words or T-number" className={clsx(controlClass(), 'pl-8')} />
          </label>
          <Segmented label="Which tasks" value={origin} onChange={setOrigin} options={[{ id: 'all', label: 'All' }, { id: 'owner', label: 'Yours' }, { id: 'bug', label: 'Bugs the team found' }]} />
        </div>
        {pages.isPending ? <SkeletonRows rows={5} />
          : pages.error ? <Alert tone="danger" title="Could not load your tasks" onRetry={() => void pages.refetch()}>{pages.error.message}</Alert>
          : done.length === 0 ? <EmptyState icon={<CheckCircle2 className="h-5 w-5" />} title={q || origin !== 'all' ? 'Nothing matches' : 'Nothing finished yet'} text={q || origin !== 'all' ? 'Try other words or another filter.' : 'Tasks land here when they reach staging or stop.'} />
          : (
            <>
              <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">{done.map((t) => <Row key={t.id} t={t} />)}</ul>
              {pages.hasNextPage && (
                <div className="flex justify-center">
                  <Button variant="secondary" disabled={pages.isFetchingNextPage} onClick={() => void pages.fetchNextPage()}>{pages.isFetchingNextPage ? 'Loading…' : 'Show older tasks'}</Button>
                </div>
              )}
            </>
          )}
      </section>
      <CostAnalytics />
    </div>
  );
}
