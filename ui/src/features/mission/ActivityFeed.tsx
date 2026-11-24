/**
 * The live timeline: what happened across every task, newest first, in the chat's own words.
 * New lines slide in at the top as core reports them.
 */

import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import clsx from 'clsx';
import { Activity } from 'lucide-react';
import { useActivity, type ActivityItem } from '../../data/queries';
import { look } from '../../agents';
import { taskPath } from '../../shell/nav';
import { Alert, EmptyState, Skeleton, StatusDot } from '../../ui';

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const who = (a: ActivityItem) => (a.author === 'owner' ? { name: 'You', color: 'rgb(var(--agent-owner))' } : a.author === 'fryday' ? { name: 'FryDay', color: 'rgb(var(--accent))' } : { name: look(a.author).name, color: look(a.author).color });

export default function ActivityFeed({ className, limit = 40 }: { className?: string; limit?: number }) {
  const feed = useActivity(limit);
  return (
    <section aria-label="Live activity" className={clsx('flex min-h-0 flex-col', className)}>
      <div className="flex items-center gap-2 px-4 py-2">
        <Activity aria-hidden className="h-4 w-4 text-accent" />
        <h2 className="text-sm font-semibold text-fg">Live activity</h2>
        <StatusDot tone="ok" pulse className="ml-1" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {feed.isPending ? <div className="space-y-2 px-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-4" />)}</div>
          : feed.error ? <Alert tone="danger" title="Could not load the activity" onRetry={() => void feed.refetch()}>{feed.error.message}</Alert>
          : !feed.data?.length ? <EmptyState compact title="Quiet so far" text="Hand-offs, checks and questions show up here as they happen." />
          : (
            <ol className="space-y-0.5">
              <AnimatePresence initial={false}>
                {feed.data.map((a) => {
                  const w = who(a);
                  return (
                    <motion.li key={a.id} layout initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                      className="flex items-baseline gap-2 rounded-control px-2 py-1 text-xs hover:bg-surface-2">
                      <time className="w-11 flex-shrink-0 tabular-nums text-muted" dateTime={new Date(a.at).toISOString()}>{time(a.at)}</time>
                      <span className="w-24 flex-shrink-0 truncate font-semibold" style={{ color: w.color }}>{w.name}</span>
                      <Link to={taskPath(a.taskId)} title={a.taskTitle} className="flex-shrink-0 font-mono text-accent hover:underline">{a.taskId}</Link>
                      <span className={clsx('min-w-0 flex-1 truncate', a.kind === 'question' ? 'text-warn' : 'text-fg')} title={a.text}>{a.text}</span>
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ol>
          )}
      </div>
    </section>
  );
}
