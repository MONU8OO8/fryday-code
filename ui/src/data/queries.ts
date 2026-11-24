/**
 * Every read a screen makes, as a query: cached, shared between screens, reloaded when core
 * says it changed (liveSync.ts), never fetched twice at once. A screen reads `data`, `isPending`
 * (first load: show a skeleton) and `error` (show an Alert with Try again → `refetch`).
 *
 * Writes go through useAction(), which reloads what they change and shows a toast on failure.
 */

import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { coreApi } from '../hooks/useSse';
import { keys, type OverviewParams } from './keys';
import { errorText } from './apiError';
import { useToast } from '../ui/Toast';
import type { OverviewItem, TaskStory } from '../storyTypes';
import type { Lane } from '../runTypes';

export interface OverviewPage { tasks: OverviewItem[]; nextCursor: number | null }

export interface TaskRun {
  id: string; role: string; round: number; state: string; model: string | null; engine: string;
  error: string | null; exitCode: number | null; tokenLimit: number | null; startedAt: number; endedAt: number | null;
  tokens: { counted: number; input: number; output: number; cacheWrite: number; reused: number };
}

export interface ActivityItem { id: number; taskId: string; taskTitle: string; author: string; kind: 'note' | 'question' | 'answer' | 'event' | 'reply'; text: string; at: number }

export interface UsageDay { day: string; counted: number; reused: number; byRole: Record<string, number> }
export interface RoleUsage { role: string; runs: number; budgetStops: number; model: string | null; inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number }
export interface UsageSummary { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number }

const query = (params: Record<string, string | number | undefined>) => {
  const q = Object.entries(params).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');
  return q ? `?${q}` : '';
};
const enc = encodeURIComponent;

/** Open tasks and the newest finished ones (the board, the list, the palette). */
export function useOverview(params: OverviewParams = {}) {
  return useQuery({
    queryKey: keys.overview(params),
    queryFn: () => coreApi.get(`/tasks/overview${query({ ...params })}`) as Promise<OverviewPage>,
  });
}

/** Finished tasks, a page at a time (History). Open tasks come with the first page. */
export function useOverviewPages(params: OverviewParams = {}) {
  return useInfiniteQuery({
    queryKey: [...keys.overview(params), 'pages'],
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) => coreApi.get(`/tasks/overview${query({ ...params, limit: params.limit ?? 30, cursor: pageParam })}`) as Promise<OverviewPage>,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useStory(id: string | undefined) {
  return useQuery({ queryKey: keys.story(id ?? ''), enabled: !!id, queryFn: () => coreApi.get(`/tasks/${enc(id!)}/story`) as Promise<TaskStory> });
}

/** The full record of a task (plan, rounds, release, flow): the detail tabs. */
export function useTask<T = Record<string, unknown>>(id: string | undefined) {
  return useQuery({ queryKey: keys.task(id ?? ''), enabled: !!id, queryFn: () => coreApi.get(`/tasks/${enc(id!)}`) as Promise<T> });
}

/** Code core found by search and put into an agent's prompt (instead of the agent reading files for it). */
export interface ContextPack { role: string; tokens: number; at: number }

export function useRuns(id: string | undefined) {
  return useQuery({
    queryKey: keys.runs(id ?? ''), enabled: !!id,
    queryFn: async () => { const d = (await coreApi.get(`/tasks/${enc(id!)}/runs`)) as { runs: TaskRun[]; packs?: ContextPack[] }; return { runs: d.runs, packs: d.packs ?? [] }; },
  });
}

export function useEvidence(id: string | undefined) {
  return useQuery({
    queryKey: keys.evidence(id ?? ''), enabled: !!id,
    queryFn: async () => ((await coreApi.get(`/tasks/${enc(id!)}/evidence`)) as { evidence: Array<{ round: number; shots: string[] }> }).evidence,
  });
}

export function useProjects<T = { id: string; name: string; verified: boolean }>() {
  return useQuery({ queryKey: keys.projects, queryFn: async () => ((await coreApi.get('/projects')) as { repos: T[] }).repos });
}

export function useSettings<T = Record<string, unknown>>() {
  return useQuery({ queryKey: keys.settings, queryFn: () => coreApi.get('/settings') as Promise<T> });
}

export function useUsageToday() {
  return useQuery({ queryKey: keys.usageToday, queryFn: async () => ((await coreApi.get('/usage/today')) as { usage: UsageSummary }).usage });
}

export function useUsageByRole(days: number) {
  return useQuery({ queryKey: keys.usageByRole(days), queryFn: async () => ((await coreApi.get(`/usage/by-role?days=${days}`)) as { roles: RoleUsage[] }).roles });
}

export function useUsageSeries(days: number) {
  return useQuery({ queryKey: keys.usageSeries(days), queryFn: async () => ((await coreApi.get(`/usage/series?days=${days}`)) as { series: UsageDay[] }).series });
}

/** What happened across every task, newest first (the live timeline). */
export function useActivity(limit = 50) {
  return useQuery({ queryKey: [...keys.activity, limit], queryFn: async () => ((await coreApi.get(`/activity?limit=${limit}`)) as { items: ActivityItem[] }).items });
}

export function useLanes() {
  return useQuery({ queryKey: keys.lanes, queryFn: async () => ((await coreApi.get('/agents/roles')) as { lanes: Lane[] }).lanes });
}

export function useApprovals<T = Record<string, unknown>>(state: 'pending' | 'all' = 'pending') {
  return useQuery({ queryKey: keys.approvals(state), queryFn: async () => ((await coreApi.get(`/approvals${state === 'all' ? '?state=all' : ''}`)) as { approvals: T[] }).approvals });
}

/**
 * A change: calls `run`, then reloads `stale` (and whatever core's events say changed).
 * A failure is shown as a toast unless `quiet`; the error is also returned for a form to show.
 */
export function useAction<A = void, R = unknown>(run: (arg: A) => Promise<R>, opts: { stale?: QueryKey[]; success?: string; quiet?: boolean } = {}) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: run,
    onSuccess: () => {
      for (const key of opts.stale ?? []) void client.invalidateQueries({ queryKey: key });
      if (opts.success) toast({ tone: 'ok', title: opts.success });
    },
    onError: (err) => { if (!opts.quiet) toast({ tone: 'danger', title: 'That did not work', text: errorText(err) }); },
  });
}
