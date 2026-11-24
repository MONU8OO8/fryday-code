/**
 * Mission Control, the home of FryDay Code: the task rail on the left, the team room in the
 * middle (or the task you opened, or a new task), the live activity along the bottom. On a
 * phone the three are tabs: Tasks, Team, Activity; an open task fills the screen.
 */

import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { LayoutList, Radar, Activity } from 'lucide-react';
import { useLanes, useOverview } from '../data/queries';
import TaskRail from '../features/mission/TaskRail';
import TeamRoom, { StationList, roomState } from '../features/mission/TeamRoom';
import ActivityFeed from '../features/mission/ActivityFeed';
import StationSheet from '../features/mission/StationSheet';
import type { Place } from '../features/mission/stations';
import TaskFocus, { TASK_TABS, type TaskTab } from '../features/task/TaskFocus';
import NewTask from '../features/task/NewTask';
import { Alert, Segmented, Skeleton } from '../ui';

type PhoneView = 'tasks' | 'team' | 'activity';

/** The room is drawn as a room only where it has the width for it; narrower, as a list. */
const ROOM_MIN_PX = 720;

/** The width of an element, followed as it resizes; measured again whenever the element mounts. */
function useWidth<T extends HTMLElement>() {
  const [el, setEl] = useState<T | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return;
    setWidth(el.getBoundingClientRect().width);
    const ro = new ResizeObserver(([e]) => setWidth(e!.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width] as const;
}

export default function MissionView({ creating = false }: { creating?: boolean }) {
  const { id, tab } = useParams<{ id?: string; tab?: string }>();
  const overview = useOverview();
  const lanes = useLanes();
  const [station, setStation] = useState<Place | null>(null);
  const [phone, setPhone] = useState<PhoneView>('team');
  const [roomRef, roomWidth] = useWidth<HTMLDivElement>();
  const tasks = overview.data?.tasks ?? [];
  const state = roomState(tasks, lanes.data ?? []);
  const focus = id ? <TaskFocus id={id} tab={(TASK_TABS as string[]).includes(tab ?? '') ? (tab as TaskTab) : 'chat'} /> : null;
  const working = [...state.live.values()].filter((l) => l.length).length;
  const needYou = tasks.filter((t) => t.group === 'needs_you').length;

  const room = (
    <div ref={roomRef} className="p-4 md:p-6">
      <div className="mb-4 flex flex-wrap items-end gap-x-4 gap-y-1">
        <div className="min-w-0 flex-1">
          <h1 className="text-title text-fg">Team room</h1>
          <p className="text-sm text-muted">
            {working ? `${working} agent${working === 1 ? '' : 's'} at work` : 'The team is idle'}{needYou ? ` · ${needYou} task${needYou === 1 ? '' : 's'} need${needYou === 1 ? 's' : ''} you` : ''} · click a station to see what it is doing
          </p>
        </div>
      </div>
      {overview.error ? <Alert tone="danger" title="Could not load the team room" onRetry={() => void overview.refetch()}>{overview.error.message}</Alert>
        : overview.isPending ? <Skeleton className="h-[30rem]" />
        : (
          <>
            {roomWidth >= ROOM_MIN_PX ? <TeamRoom state={state} onOpenStation={setStation} /> : <StationList state={state} onOpenStation={setStation} />}
          </>
        )}
    </div>
  );

  return (
    <div className="flex h-full min-h-0">
      <TaskRail tasks={tasks} loading={overview.isPending} error={overview.error} onRetry={() => void overview.refetch()} selected={id ?? null}
        className="hidden w-80 flex-shrink-0 border-r border-line xl:flex" />
      <div className="flex min-w-0 flex-1 flex-col">
        {/* A phone: the three parts as tabs, unless a task or a new task is open. */}
        {!focus && !creating && (
          <div className="border-b border-line bg-surface px-4 py-2 xl:hidden">
            <Segmented label="Mission view" value={phone} onChange={setPhone} options={[
              { id: 'tasks', label: 'Tasks', icon: LayoutList }, { id: 'team', label: 'Team', icon: Radar }, { id: 'activity', label: 'Activity', icon: Activity },
            ]} />
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {focus ?? (creating ? <div className="mx-auto max-w-3xl p-4 md:p-6"><NewTask /></div> : (
            <>
              <div className={phone === 'team' ? '' : 'hidden xl:block'}>{room}</div>
              {phone === 'tasks' && <TaskRail tasks={tasks} loading={overview.isPending} error={overview.error} onRetry={() => void overview.refetch()} selected={null} className="min-h-full xl:hidden" />}
              {phone === 'activity' && <ActivityFeed className="py-2 xl:hidden" />}
            </>
          ))}
        </div>
        {!focus && !creating && <ActivityFeed className="hidden h-52 flex-shrink-0 border-t border-line bg-surface xl:flex" />}
      </div>
      <StationSheet place={station} lanes={lanes.data ?? []} tasks={station ? state.byStation.get(station as never) ?? [] : []} onClose={() => setStation(null)} />
    </div>
  );
}
