/**
 * A station opened from the team room: what this agent is doing now, the tasks it holds, its
 * recent runs and how it has been doing. A run opens its step-by-step drawer.
 */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bot } from 'lucide-react';
import { fmtDuration, fmtTokens, look } from '../../agents';
import { RUN_STATE, type Lane } from '../../runTypes';
import type { OverviewItem } from '../../storyTypes';
import RunDrawer from '../../components/RunDrawer';
import { taskPath } from '../../shell/nav';
import { Badge, EmptyState, Sheet, buttonClass } from '../../ui';
import { Packet } from './TeamRoom';
import { at, type Place } from './stations';

export default function StationSheet({ place, lanes, tasks, onClose }: { place: Place | null; lanes: Lane[]; tasks: OverviewItem[]; onClose: () => void }) {
  const [run, setRun] = useState<string | null>(null);
  if (!place) return null;
  const station = at(place);
  const l = look(station.role);
  const mine = lanes.filter((x) => station.lanes.includes(x.role));
  const live = mine.flatMap((x) => x.live);
  const recent = mine.flatMap((x) => x.recent).sort((a, b) => b.startedAt - a.startedAt).slice(0, 8);
  const card = mine[0]?.scorecard?.week;
  const Icon = l.icon;
  return (
    <>
      <Sheet open onClose={onClose} width="md" title={<span className="flex items-center gap-2"><span className="flex h-7 w-7 items-center justify-center rounded-full" style={{ background: l.tint, color: l.color }}><Icon aria-hidden className="h-4 w-4" /></span>{l.name}</span>} description={l.job}>
        <div className="space-y-5">
          <section>
            <h3 className="mb-2 text-micro font-semibold uppercase tracking-wide text-muted">Now</h3>
            {live.length === 0 ? <p className="text-sm text-muted">Not working on anything.</p> : (
              <ul className="space-y-2">
                {live.map((r) => (
                  <li key={r.runId}>
                    <button type="button" onClick={() => setRun(r.runId)} className="w-full rounded-card border border-line p-3 text-left hover:border-accent/40">
                      <div className="flex items-center gap-2 text-sm"><Badge tone="accent" dot>Working</Badge><span className="font-mono text-xs text-muted">{r.taskId}</span><span className="ml-auto text-xs tabular-nums text-muted">{fmtTokens(r.tokens)}{r.limit ? ` / ${fmtTokens(r.limit)}` : ''}</span></div>
                      <p className="mt-1 truncate text-sm text-fg">{r.taskTitle}</p>
                      {r.now && <p className="mt-0.5 truncate text-xs text-muted">{r.now.tool ? [r.now.tool, r.now.hint].filter(Boolean).join(' · ') : r.now.text}</p>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {tasks.length > 0 && (
            <section>
              <h3 className="mb-2 text-micro font-semibold uppercase tracking-wide text-muted">Tasks here</h3>
              <ul className="space-y-1.5">
                {tasks.map((t) => (
                  <li key={t.id} className="flex items-center gap-2 text-sm"><Packet task={t} size="sm" /><Link to={taskPath(t.id)} onClick={onClose} className="min-w-0 flex-1 truncate text-fg hover:text-accent">{t.title}</Link></li>
                ))}
              </ul>
            </section>
          )}
          {card && (
            <section>
              <h3 className="mb-2 text-micro font-semibold uppercase tracking-wide text-muted">Last 7 days</h3>
              <dl className="grid grid-cols-3 gap-2 text-center">
                {[['Runs', String(card.runs)], ['Tokens / task', card.tokensPerTask === null ? '–' : fmtTokens(card.tokensPerTask)], ['Stopped', String(card.stops.timeout + card.stops.budget + card.stops.failed)]].map(([k, v]) => (
                  <div key={k} className="rounded-control bg-surface-2 px-2 py-2"><dt className="text-micro text-muted">{k}</dt><dd className="text-heading tabular-nums text-fg">{v}</dd></div>
                ))}
              </dl>
            </section>
          )}
          <section>
            <h3 className="mb-2 text-micro font-semibold uppercase tracking-wide text-muted">Recent runs</h3>
            {recent.length === 0 ? (station.lanes.length ? <EmptyState compact icon={<Bot className="h-5 w-5" />} title="No runs yet" /> : <p className="text-sm text-muted">This step is done by FryDay itself, not an agent.</p>) : (
              <ul className="divide-y divide-line rounded-card border border-line">
                {recent.map((r) => {
                  const s = RUN_STATE[r.state] ?? { label: r.state, tone: 'neutral' as const };
                  return (
                    <li key={r.runId}>
                      <button type="button" onClick={() => setRun(r.runId)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface-2">
                        <span className="font-mono text-xs text-muted">{r.taskId ?? 'chat'}</span>
                        <span className="min-w-0 flex-1 truncate text-fg">{r.taskTitle ?? 'Talking with you'}</span>
                        <Badge tone={s.tone}>{s.label}</Badge>
                        <span className="w-12 text-right text-xs tabular-nums text-muted">{fmtTokens(r.tokens)}</span>
                        <span className="hidden w-14 text-right text-xs tabular-nums text-muted sm:inline">{r.endedAt ? fmtDuration(r.endedAt - r.startedAt) : ''}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <Link to="/agents" onClick={onClose} className={buttonClass('secondary', 'sm')}>Every agent on the Agents page</Link>
        </div>
      </Sheet>
      <RunDrawer runId={run} onClose={() => setRun(null)} />
    </>
  );
}
