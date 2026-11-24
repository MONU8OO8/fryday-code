/**
 * The task rail: every open task and the newest finished ones, by what they need. Search by
 * words or id; the filter keeps its counts so you see at a glance what waits for you. The task
 * you have open is marked; a task that moves to another group slides there.
 */

import { useMemo, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import clsx from 'clsx';
import { Plus, Search } from 'lucide-react';
import type { OverviewItem, TaskGroup } from '../../storyTypes';
import { GROUP_TITLE, ago } from '../../plain';
import { fmtTokens } from '../../agents';
import { NEW_TASK, taskPath } from '../../shell/nav';
import { Alert, Badge, EmptyState, Segmented, SkeletonRows, StatusDot, buttonClass, controlClass } from '../../ui';

type Filter = 'all' | TaskGroup;
const ORDER: TaskGroup[] = ['needs_you', 'working', 'waiting', 'done'];
const DOT = { needs_you: 'warn', working: 'accent', waiting: 'neutral', done: 'ok' } as const;

function Row({ t, selected }: { t: OverviewItem; selected: boolean }) {
  const stops = t.journey.stops;
  return (
    <motion.li layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <NavLink to={taskPath(t.id)} aria-current={selected ? 'page' : undefined}
        className={clsx('relative block rounded-control px-3 py-2.5 transition-colors',
          selected ? 'bg-accent/10 ring-1 ring-inset ring-accent/25' : 'hover:bg-surface-2')}>
        <div className="flex items-start gap-2">
          <StatusDot tone={t.state === 'failed' ? 'danger' : DOT[t.group]} pulse={t.group === 'working' && !!t.board?.agent} className="mt-1.5" />
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-sm font-medium leading-snug text-fg">{t.title}</p>
            <p className="mt-0.5 truncate text-xs text-muted">{t.line}</p>
            <div className="mt-1.5 flex items-center gap-2">
              <span className="font-mono text-micro text-muted">{t.id}</span>
              <span aria-hidden className="flex gap-0.5">
                {stops.map((s) => (
                  <span key={s.id} className={clsx('h-1 w-3 rounded-full', s.state === 'done' ? 'bg-ok' : s.state === 'active' ? 'bg-accent' : s.state === 'waiting' ? 'bg-warn' : s.state === 'failed' ? 'bg-danger' : 'bg-line')} />
                ))}
              </span>
              {t.board && (t.board.priority === 'p0' || t.board.priority === 'p1') && <Badge tone={t.board.priority === 'p0' ? 'bad' : 'warn'} className="!px-1.5 !py-0 text-micro">{t.board.priority.toUpperCase()}</Badge>}
              {t.board?.bug && <Badge tone="bad" className="!px-1.5 !py-0 text-micro">bug</Badge>}
              <span className="ml-auto text-micro text-muted">{t.usedTokens ? fmtTokens(t.usedTokens) : ago(t.updatedAt)}</span>
            </div>
          </div>
        </div>
      </NavLink>
    </motion.li>
  );
}

export default function TaskRail({ tasks, loading, error, onRetry, selected, className }: {
  tasks: OverviewItem[]; loading: boolean; error: Error | null; onRetry: () => void; selected: string | null; className?: string;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const counts = useMemo(() => Object.fromEntries(ORDER.map((g) => [g, tasks.filter((t) => t.group === g).length])) as Record<TaskGroup, number>, [tasks]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return tasks.filter((t) => (filter === 'all' || t.group === filter) && (!s || t.title.toLowerCase().includes(s) || t.id.toLowerCase() === s || (t.projectName ?? '').toLowerCase().includes(s)));
  }, [tasks, filter, q]);
  const groups = ORDER.map((g) => [g, shown.filter((t) => t.group === g)] as const).filter(([, list]) => list.length > 0);

  return (
    <section aria-label="Tasks" className={clsx('flex min-h-0 flex-col bg-surface', className)}>
      <div className="space-y-2 border-b border-line p-3">
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-heading text-fg">Tasks</h2>
          <Link to={NEW_TASK} className={buttonClass('primary', 'sm')}><Plus aria-hidden className="h-3.5 w-3.5" />New</Link>
        </div>
        <label className="relative block">
          <span className="sr-only">Search tasks</span>
          <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks" className={clsx(controlClass(), '!py-1.5 pl-8')} />
        </label>
        <div className="overflow-x-auto [scrollbar-width:none]">
          <Segmented size="sm" label="Show" value={filter} onChange={setFilter} options={[
            { id: 'all', label: `All ${tasks.length}` },
            { id: 'needs_you', label: `You ${counts.needs_you}` },
            { id: 'working', label: `Working ${counts.working}` },
            { id: 'waiting', label: `Queued ${counts.waiting}` },
            { id: 'done', label: `Done ${counts.done}` },
          ]} />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {loading ? <SkeletonRows rows={5} />
          : error ? <Alert tone="danger" title="Could not load the tasks" onRetry={onRetry}>{error.message}</Alert>
          : tasks.length === 0 ? <EmptyState compact title="No tasks yet" text="Tell the team what you want done." action={<Link to={NEW_TASK} className={buttonClass('primary', 'sm')}>New task</Link>} />
          : groups.length === 0 ? <p className="px-3 py-6 text-center text-sm text-muted">Nothing matches.</p>
          : groups.map(([g, list]) => (
            <div key={g} className="mb-3">
              <h3 className="px-3 pb-1 pt-1 text-micro font-semibold uppercase tracking-wide text-muted">{GROUP_TITLE[g]} · {list.length}</h3>
              <ul className="space-y-0.5"><AnimatePresence initial={false}>{list.map((t) => <Row key={t.id} t={t} selected={selected === t.id} />)}</AnimatePresence></ul>
            </div>
          ))}
      </div>
    </section>
  );
}
