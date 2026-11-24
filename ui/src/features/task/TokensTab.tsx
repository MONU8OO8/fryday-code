/**
 * Tokens: how much of the task's limit is used, by which agent, and every run with its model,
 * how long it took and why it stopped. Counted tokens are input + output + cache writes;
 * context reused from the cache is shown apart and never counted. No money.
 */

import { Coins } from 'lucide-react';
import { useRuns } from '../../data/queries';
import { fmtDuration, fmtTokens, look, modelName } from '../../agents';
import { RUN_STATE } from '../../runTypes';
import { Alert, Badge, Card, EmptyState, SkeletonRows, Table, Td, Th } from '../../ui';
import type { TaskRecordApi } from './useTaskRecord';

export default function TokensTab({ t }: { t: TaskRecordApi }) {
  const { task, flow } = t.rec!;
  const runs = useRuns(task.id);
  if (runs.isPending) return <SkeletonRows rows={3} />;
  if (runs.error) return <Alert tone="danger" title="Could not load the runs" onRetry={() => void runs.refetch()}>{String(runs.error.message)}</Alert>;
  const list = runs.data?.runs ?? [];
  const packs = runs.data?.packs ?? [];
  const packTokens = packs.reduce((n, p) => n + p.tokens, 0);
  if (!list.length) return <EmptyState icon={<Coins className="h-5 w-5" />} title="No agent has run yet" text="Each agent's tokens appear here as it works." />;
  const limit = flow?.budget.limitTokens ?? 0;
  const used = list.reduce((n, r) => n + r.tokens.counted, 0);
  const reused = list.reduce((n, r) => n + r.tokens.reused, 0);
  const byRole = new Map<string, number>();
  for (const r of list) byRole.set(r.role, (byRole.get(r.role) ?? 0) + r.tokens.counted);
  const roles = [...byRole.entries()].sort((a, b) => b[1] - a[1]);
  const share = limit ? Math.min(1, used / limit) : 0;

  return (
    <div className="space-y-3">
      <Card padding="sm" className="p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-sm text-fg"><span className="text-title tabular-nums">{fmtTokens(used)}</span> <span className="text-muted">of {fmtTokens(limit)} tokens</span></p>
          <p className="text-xs text-muted">{fmtTokens(reused)} reused from the cache, not counted</p>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2" role="meter" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={used} aria-label="Tokens used of the task's limit">
          <div className={share > 0.85 ? 'h-full rounded-full bg-warn' : 'h-full rounded-full bg-accent'} style={{ width: `${share * 100}%` }} />
        </div>
        {packs.length > 0 && (
          <p className="mt-2 text-xs text-muted">
            Code found by search and handed to the agents: <span className="font-medium text-fg">{fmtTokens(packTokens)} tokens</span> in {packs.length} section{packs.length === 1 ? '' : 's'}, so they read less of the project themselves.
          </p>
        )}
        <ul className="mt-3 space-y-1.5">
          {roles.map(([role, n]) => {
            const l = look(role);
            return (
              <li key={role} className="flex items-center gap-2 text-sm">
                <span className="w-28 flex-shrink-0 truncate" style={{ color: l.color }}>{l.name}</span>
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full" style={{ width: `${used ? (n / used) * 100 : 0}%`, background: l.color }} /></span>
                <span className="w-14 text-right text-xs tabular-nums text-muted">{fmtTokens(n)}</span>
              </li>
            );
          })}
        </ul>
      </Card>
      <Table caption="Every agent run on this task">
        <thead><tr><Th>Agent</Th><Th>Round</Th><Th>Model</Th><Th>How it ended</Th><Th numeric>Tokens</Th><Th numeric>Reused</Th><Th numeric>Time</Th></tr></thead>
        <tbody>
          {list.map((r) => {
            const s = RUN_STATE[r.state] ?? { label: r.state, tone: 'neutral' as const };
            return (
              <tr key={r.id}>
                <Td><span style={{ color: look(r.role).color }}>{look(r.role).name}</span></Td>
                <Td>{r.round || '–'}</Td>
                <Td className="text-muted">{modelName(r.model) || r.engine}</Td>
                <Td><Badge tone={s.tone}>{s.label}</Badge>{r.error && r.state !== 'completed' && <span className="mt-0.5 block max-w-[18rem] truncate text-xs text-danger" title={r.error}>{r.error}</span>}</Td>
                <Td numeric>{fmtTokens(r.tokens.counted)}</Td>
                <Td numeric className="text-muted">{fmtTokens(r.tokens.reused)}</Td>
                <Td numeric className="text-muted">{fmtDuration((r.endedAt ?? Date.now()) - r.startedAt)}</Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </div>
  );
}
