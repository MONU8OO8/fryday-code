/** Wording helpers for the chat and the lists; names and colours come from agents.ts. */

import type { Actor, StopId, TaskGroup } from './storyTypes';
import { actorLook } from './agents';

/** Each chat actor's name, emoji and colour, from the one agent list (agents.ts). */
export const ACTORS: Record<Actor, { name: string; icon: string; color: string; tint: string }> = Object.fromEntries(
  (['understander', 'planner', 'builder', 'checks', 'checker', 'app_tester', 'page_tester', 'releaser', 'fryday', 'you'] as Actor[])
    .map((a) => { const l = actorLook(a); return [a, { name: l.name, icon: l.emoji, color: l.color, tint: l.tint }]; }),
) as Record<Actor, { name: string; icon: string; color: string; tint: string }>;

export const STOPS: Array<{ id: StopId; name: string; icon: string }> = [
  { id: 'understand', name: 'Understand', icon: '🔎' },
  { id: 'plan', name: 'Plan', icon: '🗺️' },
  { id: 'build', name: 'Build', icon: '🛠️' },
  { id: 'check', name: 'Check', icon: '🧪' },
  { id: 'approve', name: 'Your OK', icon: '🙋' },
  { id: 'live', name: 'Live', icon: '🚀' },
];

export const GROUP_TITLE: Record<TaskGroup, string> = { needs_you: 'Needs you', working: 'Agents working', waiting: 'Waiting to start', done: 'Done this week' };

export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

export const fixedTimes = (n: number) => (n === 1 ? 'fixed once' : n === 2 ? 'fixed twice' : `fixed ${n} times`);

/** An API error as one readable sentence. */
export { errorText as readError } from './data/apiError';
