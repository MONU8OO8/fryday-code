/**
 * The shell and search tools of FryDay's own agent loop, carried out inside the OS sandbox:
 *
 *   Bash          no network, writes only the workspace (the App tester: none), FryDay's own
 *                 state folder unreadable, no inherited environment (no key can be in it), and
 *                 whatever the command leaves running in the background is killed when it ends
 *   Grep, Glob    a small helper (searchHelper.mjs) with the workspace read-only: no link is
 *                 followed, no secrets file is listed, a search that never ends is stopped
 */

import path from 'path';
import { runSandboxed } from '../../../pipeline/sandbox.js';
import { getConfig } from '../../../config.js';
import { ToolError } from './files.js';
// @ts-expect-error: a plain JS module shared with the hook; it has JSDoc types only
import { resolveReal, isInside } from '../../../guard/decide.mjs';

/** The folder a search starts from, which must be inside the workspace (checked again here, after the guard). */
function rootOf(p: string | undefined, workspace: string): string {
  const real = (resolveReal as (p: string, cwd: string) => string)(p ?? '.', workspace);
  if (!(isInside as (t: string, r: string[], c: string) => boolean)(real, [workspace], workspace)) throw new ToolError(`${real} is outside this task's workspace`);
  return real;
}

const BASH_DEFAULT_MS = 120_000;
const BASH_MAX_MS = 600_000;
const SEARCH_MS = 20_000;
const HELPER = path.join(__dirname, 'searchHelper.mjs');
const GUARD_DIR = path.join(__dirname, '..', '..', '..', 'guard');

export interface ShellContext {
  workspace: string;
  scratchRoot: string;
  /** The App tester may read the workspace, never change it: the service under test runs from it. */
  readOnly: boolean;
  /** How long a search may take (tests shorten it). */
  searchTimeoutMs?: number;
}

export async function bash(input: { command: string; timeout?: number }, ctx: ShellContext): Promise<string> {
  const timeoutMs = Math.min(BASH_MAX_MS, Math.max(1000, Math.floor(input.timeout ?? BASH_DEFAULT_MS)));
  const r = await runSandboxed(input.command, {
    workspacePath: ctx.workspace, scratchRoot: ctx.scratchRoot, timeoutMs, env: {},
    readOnlyWorkspace: ctx.readOnly, denyReadPaths: [getConfig().home], sweep: true,
  });
  if (!r.started) throw new ToolError(`the command could not start in the sandbox: ${r.output.trim().slice(-300)}`);
  const head = r.timedOut ? `Stopped after ${Math.round(timeoutMs / 1000)} s (time limit).` : `Exit code ${r.exitCode}.`;
  return r.output.trim() ? `${head}\n${r.output.trim()}` : head;
}

interface HelperAnswer { ok: boolean; lines?: string[]; truncated?: boolean; total?: number; error?: string }

async function helper(request: Record<string, unknown>, ctx: ShellContext): Promise<HelperAnswer> {
  const arg = Buffer.from(JSON.stringify(request)).toString('base64');
  const timeoutMs = ctx.searchTimeoutMs ?? SEARCH_MS;
  const r = await runSandboxed(`${JSON.stringify(process.execPath)} ${JSON.stringify(HELPER)} ${arg}`, {
    workspacePath: ctx.workspace, scratchRoot: ctx.scratchRoot, timeoutMs, env: {},
    readOnlyWorkspace: true, denyReadPaths: [getConfig().home], extraReadPaths: [path.dirname(HELPER), GUARD_DIR], sweep: true,
  });
  if (r.timedOut) throw new ToolError(`the search took longer than ${Math.round(timeoutMs / 1000)} s and was stopped; make the pattern simpler`);
  const line = r.fullOutput.trim().split('\n').reverse().find((l) => l.startsWith('{'));
  if (!line) throw new ToolError(`the search could not run: ${r.output.trim().slice(-300)}`);
  const answer = JSON.parse(line) as HelperAnswer;
  if (!answer.ok) throw new ToolError(`the search failed: ${answer.error}`);
  return answer;
}

/** Glob: files matching a pattern under `path` (default: the workspace), newest first. */
export async function glob(input: { pattern: string; path?: string }, ctx: ShellContext): Promise<string> {
  const root = rootOf(input.path, ctx.workspace);
  const a = await helper({ mode: 'glob', root, pattern: input.pattern.replace(/^\.\//, '') }, ctx);
  const lines = a.lines ?? [];
  if (!lines.length) return 'No files matched.';
  return `${lines.join('\n')}${a.truncated ? `\n(${a.total ?? 'more'} matches in all; narrow the pattern)` : ''}`;
}

/** Grep: lines (or files, or counts) matching a regular expression. */
export async function grep(
  input: { pattern: string; path?: string; glob?: string; output_mode?: 'content' | 'files_with_matches' | 'count'; '-i'?: boolean; head_limit?: number },
  ctx: ShellContext,
): Promise<string> {
  try { new RegExp(input.pattern); } catch (err) { throw new ToolError(`not a valid regular expression: ${(err as Error).message}`); }
  const root = rootOf(input.path, ctx.workspace);
  const a = await helper({ mode: 'grep', root, pattern: input.pattern, ignoreCase: !!input['-i'], glob: input.glob, output: input.output_mode ?? 'files_with_matches', limit: input.head_limit }, ctx);
  const lines = a.lines ?? [];
  if (!lines.length) return 'No matches.';
  return `${lines.join('\n')}${a.truncated ? '\n(more matches not shown; narrow the search)' : ''}`;
}
