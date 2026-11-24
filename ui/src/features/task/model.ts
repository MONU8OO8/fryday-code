/**
 * The shapes of GET /api/tasks/:id (core/src/api/tasks.ts) and the words the task screens use
 * for them. One place, so every tab reads the same record.
 */

import type { BadgeTone } from '../../ui';
import type { Verification } from './VerifyCard';
import type { Deploy } from './DeployCard';
import type { Flow } from '../../components/AgentFlow';
import type { Brief, Question, Attachment, Message } from './TaskIntake';

export interface Run {
  id: string;
  role: string;
  state: string;
  round: number;
  model: string | null;
  started_at: number;
  ended_at: number | null;
  deadline_at: number | null;
  token_limit: number | null;
  error_msg: string | null;
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number };
}

export interface Task {
  id: string;
  title: string;
  description: string;
  state: string;
  created_at: number;
  plan_json: string | null;
  metadata_json: string | null;
}

export interface Plan {
  summary: string;
  approach: string;
  flow: Array<{ step: string; detail: string }>;
  files: string[];
  criteria: string[];
  testPlan: string[];
  risks: string[];
  questions: string[];
}

export interface Check {
  name: string;
  cmd: string;
  status: 'passed' | 'failed' | 'preexisting' | 'timeout' | 'error';
  exitCode: number | null;
  durationMs: number;
  output: string;
  failures?: string[];
  newFailures?: string[];
  comparedBy?: 'failures' | 'exit-code';
}

export interface Flag {
  severity: 'blocking' | 'review';
  kind: string;
  path: string;
  detail: string;
}

export interface Verdict {
  verdict: 'pass' | 'fail';
  summary: string;
  criteria: Array<{ criterion: string; met: boolean; evidence: string }>;
  issues: Array<{ severity: 'blocking' | 'minor'; file: string; description: string }>;
}

export interface Round {
  round: number;
  checks: Check[];
  flags: Flag[];
  verdict: Verdict | null;
  verify: Verification | null;
  outcome: 'passed' | 'changes_requested' | 'escalated' | 'accepted' | null;
}

export const CHECK_STYLE: Record<Check['status'], { label: string; cls: string }> = {
  passed: { label: 'passed', cls: 'text-ok' },
  failed: { label: 'failed', cls: 'text-danger' },
  timeout: { label: 'timed out', cls: 'text-danger' },
  preexisting: { label: 'failing before this task', cls: 'text-warn' },
  error: { label: 'could not run', cls: 'text-danger' },
};

export const OUTCOME_STYLE: Record<NonNullable<Round['outcome']>, { label: string; tone: BadgeTone }> = {
  passed: { label: 'Passed', tone: 'ok' },
  changes_requested: { label: 'Sent back to the Builder', tone: 'warn' },
  escalated: { label: 'Handed to you', tone: 'bad' },
  accepted: { label: 'Accepted by you', tone: 'ok' },
};

export interface Approval {
  id: string;
  action: string;
  payload_json: string;
  commit_sha: string | null;
  state: 'pending' | 'approved' | 'rejected' | 'expired' | 'executed';
}

export interface Release {
  state: 'running' | 'pushed' | 'stopped' | 'reverted';
  outcome: string | null;
  stg_branch: string;
  strategy: string | null;
  stg_before_sha: string | null;
  merge_sha: string | null;
  twin_branch: string | null;
  attempts: number | null;
  revert_sha: string | null;
}

export const RELEASE_STYLE: Record<Release['state'], { label: string; tone: BadgeTone }> = {
  running: { label: 'Releasing', tone: 'accent' },
  pushed: { label: 'On staging', tone: 'ok' },
  stopped: { label: 'Not released', tone: 'bad' },
  reverted: { label: 'Reverted', tone: 'warn' },
};

export interface Workspace {
  repoId: string;
  branch: string;
  baseRef: string;
  baseSha: string;
  headSha: string | null;
  worktreePath: string;
  removed: boolean;
  files: Array<{ status: string; path: string }>;
  /** The existing branch this task continues, if any. */
  targetBranch: string | null;
  targetOwned: boolean | null;
  pushedRef: string | null;
  pushedSha: string | null;
}

/** Everything GET /api/tasks/:id returns. */
export interface TaskRecord {
  task: Task;
  runs: Run[];
  flow: Flow | null;
  deploy: Deploy | null;
  workspaces: Workspace[];
  rounds: Round[];
  approval: Approval | null;
  release: Release | null;
  brief: Brief | null;
  questions: Question[];
  attachments: Attachment[];
  thread: Message[];
}

export const short = (text: string, max = 120) => { const flat = text.replace(/\s+/g, ' ').trim(); return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat; };

/** A task's state in plain words. */
export const PLAIN_STATE: Record<string, string> = {
  queued: 'Waiting to start', intake: 'Understanding the task', waiting_owner: 'Has a question for you', workspace: 'Setting up',
  planning: 'Planning', coding: 'Building', testing: 'Checking', verifying: 'Trying it out', awaiting_approval: 'Waiting for your OK',
  releasing: 'Putting it on staging', deploying: 'Deploying staging', deployed: 'Live on staging', failed: 'Stopped', needs_owner: 'Stopped: needs you',
  tracking: 'Sub-tasks in progress',
};

export const stateTone = (state: string): BadgeTone =>
  state === 'deployed' ? 'ok' : state === 'failed' ? 'bad' : ['awaiting_approval', 'needs_owner', 'waiting_owner'].includes(state) ? 'warn' : state === 'queued' ? 'neutral' : 'accent';

export const parsePlan = (task: Task): Plan | null => { try { return task.plan_json ? (JSON.parse(task.plan_json) as Plan) : null; } catch { return null; } };
export const taskNote = (task: Task): string | undefined => { try { return task.metadata_json ? (JSON.parse(task.metadata_json).note as string | undefined) : undefined; } catch { return undefined; } };
export const payloadOf = (a: Approval | null): Record<string, any> => { try { return a ? JSON.parse(a.payload_json) : {}; } catch { return {}; } };
