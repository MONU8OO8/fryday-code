/**
 * Every query key in one place. A key is the address of a piece of data in the cache; liveSync.ts
 * marks keys stale when core says something changed, and every screen showing them reloads.
 */

export interface OverviewParams { limit?: number; project?: string; origin?: 'owner' | 'bug'; priority?: string; q?: string }

export const keys = {
  overview: (p: OverviewParams = {}) => ['overview', p] as const,
  overviewAll: ['overview'] as const,
  task: (id: string) => ['task', id] as const,
  story: (id: string) => ['task', id, 'story'] as const,
  runs: (id: string) => ['task', id, 'runs'] as const,
  evidence: (id: string) => ['task', id, 'evidence'] as const,
  trace: (id: string) => ['task', id, 'trace'] as const,
  taskAll: (id: string) => ['task', id] as const,
  projects: ['projects'] as const,
  settings: ['settings'] as const,
  connections: ['connections'] as const,
  usageToday: ['usage', 'today'] as const,
  usageByRole: (days: number) => ['usage', 'by-role', days] as const,
  usageSeries: (days: number) => ['usage', 'series', days] as const,
  usageAll: ['usage'] as const,
  approvals: (state: 'pending' | 'all') => ['approvals', state] as const,
  approvalsAll: ['approvals'] as const,
  lanes: ['agents', 'roles'] as const,
  agentsAll: ['agents'] as const,
  lessons: ['lessons'] as const,
  graph: ['graph'] as const,
  health: ['health'] as const,
  system: ['system'] as const,
  chatInbound: ['chat-inbound'] as const,
  activity: ['activity'] as const,
};
