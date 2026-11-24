/**
 * The one list of who works on a task: each agent (and each step core does itself), with its
 * name, what it does, its icon and its colour. The flow, the chat, the Agents page, Settings and
 * the board all read it, so they always agree.
 *
 * Ids are core's role ids. The chat speaks of actors (story.ts); actorLook() maps them here.
 * Colours are the --agent-* variables in index.css, so they change with light and dark.
 */

import { FileSearch, ClipboardList, CodeXml, ListChecks, Eye, ServerCog, Monitor, User, Rocket, MessageCircle, Wrench, GitMerge, Lightbulb, type LucideIcon } from 'lucide-react';
import type { Actor } from './storyTypes';

export type RoleId = 'analyst' | 'planner' | 'coder' | 'checks' | 'reviewer' | 'api_tester' | 'ui_tester' | 'owner' | 'release' | 'deploy' | 'fryday' | 'reflector' | 'system';

export interface AgentLook {
  id: RoleId;
  name: string;
  /** What it does, in a few words. */
  job: string;
  icon: LucideIcon;
  /** For the simple chat's small markers. */
  emoji: string;
  /** CSS colour (a theme variable): use in style={{ color }} or style={{ fill }}, not in SVG attributes. */
  color: string;
  /** The same colour, faint: a background behind the icon. */
  tint: string;
}

const make = (id: RoleId, name: string, job: string, icon: LucideIcon, emoji: string): AgentLook =>
  ({ id, name, job, icon, emoji, color: `rgb(var(--agent-${id}))`, tint: `rgb(var(--agent-${id}) / 0.14)` });

export const AGENTS: Record<RoleId, AgentLook> = {
  analyst: make('analyst', 'Understander', 'understands the task', FileSearch, '🔎'),
  planner: make('planner', 'Planner', 'design and acceptance criteria', ClipboardList, '🗺️'),
  coder: make('coder', 'Builder', 'writes the change', CodeXml, '🛠️'),
  checks: make('checks', 'Automatic checks', "the project's own tests", ListChecks, '✔️'),
  reviewer: make('reviewer', 'Checker', 'reads the change', Eye, '🧪'),
  api_tester: make('api_tester', 'App tester', 'uses the running service', ServerCog, '📡'),
  ui_tester: make('ui_tester', 'Page tester', 'uses the pages in a browser', Monitor, '🖥️'),
  owner: make('owner', 'You', 'answers and approves', User, '🙋'),
  release: make('release', 'Releaser', 'push and merge into staging', GitMerge, '🚀'),
  deploy: make('deploy', 'Deploy', 'Jenkins deploys staging', Rocket, '🚀'),
  fryday: make('fryday', 'Lead', 'FryDay: talks with you and keeps the board', MessageCircle, '⚡'),
  reflector: make('reflector', 'Reflector', 'proposes lessons after a task', Lightbulb, '💡'),
  system: make('system', 'System', 'small internal runs', Wrench, '⚙️'),
};

/** Other names core uses for the same agent. */
const ALIAS: Record<string, RoleId> = { tester: 'reviewer' };

export const look = (role: string): AgentLook =>
  AGENTS[(ALIAS[role] ?? role) as RoleId] ?? { ...AGENTS.system, name: role, job: '' };

const ROLE_OF_ACTOR: Record<Actor, RoleId> = {
  understander: 'analyst', planner: 'planner', builder: 'coder', checks: 'checks', checker: 'reviewer',
  app_tester: 'api_tester', page_tester: 'ui_tester', releaser: 'release', fryday: 'fryday', you: 'owner',
};

/** The look of an actor named in the chat. The chat says "FryDay" for the Lead. */
export const actorLook = (actor: Actor): AgentLook =>
  actor === 'fryday' ? { ...AGENTS.fryday, name: 'FryDay' } : AGENTS[ROLE_OF_ACTOR[actor]];

/** 950, 12.3k, 1.2M — the same short form core writes (formatTokens in core/src/pipeline/plainWords.ts). */
export function fmtTokens(n: number): string {
  const v = Math.max(0, Math.round(Number.isFinite(n) ? n : 0));
  const short = (x: number, unit: string) => `${x >= 100 ? Math.round(x) : Number(x.toFixed(1))}${unit}`;
  if (v < 1000) return String(v);
  if (v < 999_500) return short(v / 1000, 'k');
  return short(v / 1_000_000, 'M');
}

/** "1.5M", "400k", "250,000" or "250000" → a whole number of tokens; null when it is not one. */
export function parseTokens(text: string): number | null {
  const m = text.trim().replace(/[,_\s]/g, '').match(/^(\d+(?:\.\d+)?)([kKmM]?)$/);
  if (!m) return null;
  const n = Math.round(Number(m[1]) * (m[2] === '' ? 1 : m[2].toLowerCase() === 'k' ? 1000 : 1_000_000));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

interface TokenCounts { inputTokens: number; outputTokens: number; cacheWriteTokens: number }
/**
 * The tokens that count toward a limit: input + output + cache writes. Cache reads are shown
 * apart, as "reused". The same rule as countedTokens in core/src/runner/usage.ts.
 */
export const countedTokens = (u: TokenCounts) => (u.inputTokens ?? 0) + (u.outputTokens ?? 0) + (u.cacheWriteTokens ?? 0);

export function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

/** "claude-sonnet-5-5" → "Sonnet 5.5" */
export const modelName = (id: string | null | undefined) =>
  id ? id.replace(/^claude-/, '').replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/^\w/, (c) => c.toUpperCase()) : '';
