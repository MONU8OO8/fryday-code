/**
 * Live updates in one table: for each event core sends (core/src/api/events.ts), which cached
 * data is now out of date. Screens never listen for events to reload; they read queries, and
 * this keeps the queries fresh. When the stream comes back after a drop, or core says it could
 * not replay what was missed ("resync"), everything is reloaded.
 */

import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { keys } from './keys';
import { onReconnect, subscribe } from '../hooks/useSse';

type Ev = Record<string, unknown>;
const taskOf = (e: Ev): string | null => (typeof e['taskId'] === 'string' ? e['taskId'] : typeof (e['task'] as { id?: unknown } | undefined)?.id === 'string' ? (e['task'] as { id: string }).id : null);
const forTask = (e: Ev): QueryKey[] => { const id = taskOf(e); return id ? [keys.taskAll(id)] : []; };

/** Event type → the keys it makes stale. */
export const STALE_AFTER: Record<string, (e: Ev) => QueryKey[]> = {
  task_created: () => [keys.overviewAll],
  task_updated: (e) => [keys.overviewAll, keys.activity, ...forTask(e)],
  task_cancelled: (e) => [keys.overviewAll, ...forTask(e)],
  task_message: (e) => [keys.activity, ...forTask(e)],
  round_updated: (e) => [keys.overviewAll, ...forTask(e)],
  release_updated: (e) => [keys.overviewAll, ...forTask(e)],
  deploy_updated: (e) => [keys.overviewAll, ...forTask(e)],
  questions_updated: (e) => [keys.overviewAll, ...forTask(e)],
  plan_ready: (e) => forTask(e),
  brief_ready: (e) => forTask(e),
  workspace_ready: (e) => forTask(e),
  workspace_removed: (e) => forTask(e),
  workspace_updated: (e) => forTask(e),
  health: () => [keys.health],
  chat_inbound_updated: () => [keys.chatInbound],
  verify_shot: (e) => { const id = taskOf(e); return id ? [keys.story(id), keys.evidence(id)] : []; },
  approval_requested: (e) => [keys.approvalsAll, keys.overviewAll, ...forTask(e)],
  approval_resolved: (e) => [keys.approvalsAll, keys.overviewAll, ...forTask(e)],
  run_started: (e) => [keys.agentsAll, keys.overviewAll, ...forTask(e)],
  run_exit: (e) => [keys.agentsAll, keys.overviewAll, ...forTask(e)],
  usage_updated: (e) => [keys.usageAll, ...forTask(e)],
  board_reordered: () => [keys.overviewAll],
  scheduler: () => [keys.overviewAll],
  bugs_updated: () => [keys.overviewAll],
  lessons_updated: () => [keys.lessons],
  graph_updated: () => [keys.graph],
  projects_updated: () => [keys.projects, keys.graph],
  settings_updated: () => [keys.settings],
  connections_updated: () => [keys.connections],
};

/** run_event comes several times a second while an agent works: its keys reload at most this often. */
const RUN_EVENT_EVERY_MS = 1500;

export function startLiveSync(client: QueryClient): () => void {
  const pending = new Map<string, QueryKey>();
  let timer: number | null = null;
  const flushRunEvents = () => {
    timer = null;
    for (const key of pending.values()) void client.invalidateQueries({ queryKey: key });
    pending.clear();
  };
  const handler = {
    current: (e: Ev) => {
      const type = String(e['type'] ?? '');
      if (type === 'resync') { void client.invalidateQueries(); return; }
      if (type === 'run_event') {
        const id = taskOf(e);
        if (id) pending.set(id, keys.story(id));
        pending.set('lanes', keys.lanes);
        if (timer === null) timer = window.setTimeout(flushRunEvents, RUN_EVENT_EVERY_MS);
        return;
      }
      for (const key of STALE_AFTER[type]?.(e) ?? []) void client.invalidateQueries({ queryKey: key });
    },
  };
  const stopEvents = subscribe('/api/events', handler);
  const stopReconnect = onReconnect(() => void client.invalidateQueries());
  return () => {
    stopEvents();
    stopReconnect();
    if (timer !== null) window.clearTimeout(timer);
  };
}
