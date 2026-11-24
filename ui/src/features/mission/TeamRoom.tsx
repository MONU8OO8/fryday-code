/**
 * The team room: every agent as a station on the circuit work travels, and every task as a
 * packet at the station core says it is at. When a task moves on, its packet glides along the
 * line to the next station (one shared layoutId per task); a working station pulses, its
 * incoming line flows, and it says in a few words what it is doing. Waiting and finished tasks
 * sit in the docks above, so a start or a finish is a glide too.
 *
 * Wide screens draw the room; a phone gets the same stations as a list (StationList).
 */

import { useNavigate } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import clsx from 'clsx';
import { look } from '../../agents';
import { useHealth } from '../../hooks/useHealth';
import type { OverviewItem } from '../../storyTypes';
import type { Lane, LaneRun } from '../../runTypes';
import { taskPath } from '../../shell/nav';
import { Tooltip } from '../../ui';
import { PATH, SENDBACK, STATIONS, TALK, at, curve, type Place, type Station } from './stations';

const DAY = 24 * 3600_000;
const TRAY = 4;

export interface RoomState {
  byStation: Map<Place, OverviewItem[]>;
  live: Map<Place, LaneRun[]>;
  waiting: OverviewItem[];
  finished: OverviewItem[];
}

/** Who is where, from the overview (where core put each task) and the agent lanes (who runs now). */
export function roomState(tasks: OverviewItem[], lanes: Lane[], now = Date.now()): RoomState {
  const byStation = new Map<Place, OverviewItem[]>();
  for (const t of tasks) {
    if (!t.station) continue;
    byStation.set(t.station, [...(byStation.get(t.station) ?? []), t]);
  }
  const live = new Map<Place, LaneRun[]>();
  for (const s of STATIONS) live.set(s.id, lanes.filter((l) => s.lanes.includes(l.role)).flatMap((l) => l.live));
  return {
    byStation,
    live,
    waiting: tasks.filter((t) => !t.station && t.state === 'queued'),
    finished: tasks.filter((t) => (t.state === 'deployed' || t.state === 'failed') && now - t.updatedAt < DAY).slice(0, 6),
  };
}

const tone = (t: OverviewItem) => (t.group === 'needs_you' ? 'warn' : t.state === 'failed' ? 'danger' : t.state === 'deployed' ? 'ok' : 'accent');
const TONE_BG = { warn: 'bg-warn', danger: 'bg-danger', ok: 'bg-ok', accent: 'bg-accent' } as const;

export function Packet({ task, size = 'md' }: { task: OverviewItem; size?: 'sm' | 'md' }) {
  const navigate = useNavigate();
  const t = tone(task);
  return (
    <motion.button layout layoutId={`packet-${task.id}`} type="button" onClick={() => navigate(taskPath(task.id))}
      transition={{ type: 'spring', stiffness: 260, damping: 28 }}
      title={`${task.id} · ${task.title}\n${task.line}`} aria-label={`${task.id}: ${task.title}. ${task.line}`}
      className={clsx('group inline-flex max-w-full items-center gap-1.5 rounded-full border bg-surface font-mono font-medium shadow-card transition-colors hover:border-accent/60',
        size === 'sm' ? 'px-1.5 py-0.5 text-micro' : 'px-2 py-0.5 text-xs', t === 'warn' ? 'border-warn/50 text-warn' : 'border-line text-fg')}>
      <span aria-hidden className={clsx('h-1.5 w-1.5 flex-shrink-0 rounded-full', TONE_BG[t], t === 'warn' && 'animate-pulse')} />
      {task.id}
    </motion.button>
  );
}

function doing(run: LaneRun | undefined): string | null {
  if (!run) return null;
  const n = run.now;
  if (!n) return 'starting…';
  if (n.tool) return [n.tool, n.hint].filter(Boolean).join(' · ');
  return n.text.split('\n')[0] || 'thinking…';
}

function StationCard({ station, tasks, live, onOpen, slots }: { station: Station; tasks: OverviewItem[]; live: LaneRun[]; onOpen: () => void; slots?: string }) {
  const l = look(station.role);
  const Icon = l.icon;
  const working = live.length > 0;
  const needsYou = station.id === 'owner' && tasks.length > 0;
  const status = working ? doing(live[live.length - 1]) : needsYou ? `${tasks.length} waiting for you` : station.id === 'lead' ? slots ?? 'listening' : tasks.length ? `${tasks.length} here` : 'idle';
  return (
    <div className="flex w-[9.5rem] flex-col items-center text-center">
      <button type="button" onClick={onOpen} aria-label={`${l.name}: ${status}. Open its lane`}
        className={clsx('group relative flex w-full flex-col items-center gap-1.5 rounded-card border bg-surface px-2.5 pb-2.5 pt-3 shadow-card transition-all hover:-translate-y-0.5 hover:shadow-pop',
          working ? 'border-transparent ring-2' : needsYou ? 'border-warn/50' : 'border-line')}
        style={working ? { ['--tw-ring-color' as string]: l.color } : undefined}>
        <span className="relative flex h-11 w-11 items-center justify-center rounded-full" style={{ background: l.tint, color: l.color }}>
          {working && <span aria-hidden className="absolute inset-0 animate-ping rounded-full opacity-40" style={{ background: l.color }} />}
          <Icon aria-hidden className="relative h-5 w-5" />
        </span>
        <span className="text-sm font-semibold leading-tight text-fg">{l.name}</span>
        <span className={clsx('line-clamp-2 min-h-[2rem] text-micro leading-4', working ? 'text-fg' : needsYou ? 'text-warn' : 'text-muted')}>{status}</span>
      </button>
      <div className="mt-1.5 flex min-h-[1.5rem] flex-wrap justify-center gap-1">
        <AnimatePresence initial={false}>{tasks.slice(0, TRAY).map((t) => <Packet key={t.id} task={t} />)}</AnimatePresence>
        {tasks.length > TRAY && <span className="rounded-full bg-surface-2 px-2 py-0.5 text-micro text-muted">+{tasks.length - TRAY}</span>}
      </div>
    </div>
  );
}

function Dock({ title, tasks, empty, align = 'left' }: { title: string; tasks: OverviewItem[]; empty: string; align?: 'left' | 'right' }) {
  return (
    <div className={clsx('flex min-w-0 items-center gap-2', align === 'right' && 'justify-end')}>
      <span className="flex-shrink-0 text-micro font-semibold uppercase tracking-wide text-muted">{title}</span>
      <div className="flex min-w-0 flex-wrap gap-1">
        {tasks.length ? tasks.slice(0, 6).map((t) => <Packet key={t.id} task={t} size="sm" />) : <span className="text-xs text-muted">{empty}</span>}
        {tasks.length > 6 && <span className="text-micro text-muted">+{tasks.length - 6}</span>}
      </div>
    </div>
  );
}

export default function TeamRoom({ state, onOpenStation }: { state: RoomState; onOpenStation: (s: Place) => void }) {
  const health = useHealth();
  const slots = health?.scheduler ? `${health.scheduler.slots.used} of ${health.scheduler.slots.max} slots busy` : undefined;
  const working = new Set(STATIONS.filter((s) => (state.live.get(s.id) ?? []).length > 0).map((s) => s.id));

  return (
    <LayoutGroup id="team-room">
      <div className="mb-3 grid grid-cols-2 gap-3 rounded-card border border-dashed border-line px-3 py-2">
        <Dock title="Waiting to start" tasks={state.waiting} empty="nothing queued" />
        <Dock title="Finished today" tasks={state.finished} empty="nothing yet" align="right" />
      </div>
      <div className="relative h-[clamp(26rem,calc(100dvh-26rem),32rem)]" role="group" aria-label="Team room: each agent and the tasks it holds">
        <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          <defs>
            <pattern id="room-grid" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="0.5" cy="0.5" r="0.18" style={{ fill: 'rgb(var(--line))' }} /></pattern>
          </defs>
          <rect x="-2" y="-2" width="104" height="104" fill="url(#room-grid)" opacity="0.9" />
          {PATH.map(([a, b]) => {
            const on = working.has(b); // the line into a working station flows toward it
            const color = look(at(b).role).color;
            return (
              <g key={`${a}-${b}`}>
                <path d={curve(at(a), at(b))} fill="none" vectorEffect="non-scaling-stroke" style={{ stroke: 'rgb(var(--line))', strokeWidth: 2 }} />
                {on && <path d={curve(at(a), at(b))} fill="none" vectorEffect="non-scaling-stroke" className="flow-dash" style={{ stroke: color, strokeWidth: 2.5 }} />}
              </g>
            );
          })}
          {SENDBACK.map(([a, b]) => (
            <path key={`${a}-${b}-back`} d={curve(at(a), at(b), a === 'reviewer' ? -1.4 : 0.9)} fill="none" vectorEffect="non-scaling-stroke"
              style={{ stroke: 'rgb(var(--danger) / 0.35)', strokeWidth: 1.5, strokeDasharray: '4 5' }} />
          ))}
          {TALK.map(([a, b]) => (
            <path key={`${a}-${b}-talk`} d={curve(at(a), at(b), 0.5)} fill="none" vectorEffect="non-scaling-stroke"
              style={{ stroke: 'rgb(var(--accent) / 0.35)', strokeWidth: 1.5, strokeDasharray: '1 5', strokeLinecap: 'round' }} />
          ))}
        </svg>
        {STATIONS.map((s) => (
          <div key={s.id} className="absolute -translate-x-1/2 -translate-y-[38%]" style={{ left: `${s.x}%`, top: `${s.y}%` }}>
            <StationCard station={s} tasks={state.byStation.get(s.id as never) ?? []} live={state.live.get(s.id) ?? []} slots={slots} onOpen={() => onOpenStation(s.id)} />
          </div>
        ))}
      </div>
    </LayoutGroup>
  );
}

/** The same room on a phone: the stations in the order work reaches them. */
export function StationList({ state, onOpenStation }: { state: RoomState; onOpenStation: (s: Place) => void }) {
  return (
    <LayoutGroup id="team-room">
      <div className="mb-3 space-y-2 rounded-card border border-dashed border-line px-3 py-2">
        <Dock title="Waiting" tasks={state.waiting} empty="nothing queued" />
        <Dock title="Finished" tasks={state.finished} empty="nothing yet" />
      </div>
      <ol className="relative space-y-2 before:absolute before:bottom-4 before:left-[1.6rem] before:top-4 before:w-0.5 before:bg-line">
        {STATIONS.map((s) => {
          const l = look(s.role);
          const Icon = l.icon;
          const live = state.live.get(s.id) ?? [];
          const tasks = state.byStation.get(s.id as never) ?? [];
          const status = live.length ? doing(live[live.length - 1]) : s.id === 'owner' && tasks.length ? `${tasks.length} waiting for you` : tasks.length ? `${tasks.length} here` : 'idle';
          return (
            <li key={s.id} className="relative flex items-start gap-3">
              <button type="button" onClick={() => onOpenStation(s.id)} aria-label={`${l.name}: ${status}`}
                className="relative z-10 flex h-[3.25rem] w-[3.25rem] flex-shrink-0 items-center justify-center rounded-full border-4 border-canvas" style={{ background: l.tint, color: l.color }}>
                {live.length > 0 && <span aria-hidden className="absolute inset-0 animate-ping rounded-full opacity-30" style={{ background: l.color }} />}
                <Icon aria-hidden className="h-5 w-5" />
              </button>
              <div className="min-w-0 flex-1 rounded-card border border-line bg-surface px-3 py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-fg">{l.name}</span>
                  <Tooltip text={l.job}><span className="truncate text-micro text-muted">{l.job}</span></Tooltip>
                </div>
                <p className={clsx('truncate text-xs', live.length ? 'text-fg' : 'text-muted')}>{status}</p>
                {tasks.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1">{tasks.map((t) => <Packet key={t.id} task={t} size="sm" />)}</div>}
              </div>
            </li>
          );
        })}
      </ol>
    </LayoutGroup>
  );
}
