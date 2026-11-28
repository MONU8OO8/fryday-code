/**
 * The one place a tool call of FryDay's own agent loop is carried out. Every call, whatever the
 * provider asked for, comes here:
 *
 *   1. its arguments must be a JSON object
 *   2. the guard decides (guard/decide.mjs, the same rules Claude Code's hook applies), with the
 *      run's own policy (guard/runGuard.ts buildPolicy)
 *   3. only then the executor runs, with exactly the arguments the guard saw, and checks again
 *      on what it touches (tools/files.ts, tools/shell.ts)
 *
 * A refusal is a tool result the model reads ("Refused by FryDay's guard: …"), never an action.
 */

// @ts-expect-error: a plain JS module shared with the hook; it has JSDoc types only
import { decide } from '../../guard/decide.mjs';
import type { GuardPolicyFile } from '../../guard/runGuard.js';
import { readFile, readImage, writeFile, editFile, ToolError } from './tools/files.js';
import { bash, glob, grep, type ShellContext } from './tools/shell.js';

export interface ToolImage { mediaType: string; data: string }
export interface ToolResult { content: string; isError: boolean; images?: ToolImage[] }

/** Calls an MCP tool by its full name (mcp__server__tool) on the run's own servers. */
export interface McpCaller { call(fullName: string, input: Record<string, unknown>): Promise<ToolResult> }

export interface LoopToolContext extends ShellContext {
  policy: GuardPolicyFile;
  mcp: McpCaller | null;
}

const MAX_RESULT_CHARS = 30_000;
const fail = (content: string): ToolResult => ({ content, isError: true });
const ok = (content: string): ToolResult => ({ content: content.length > MAX_RESULT_CHARS ? `${content.slice(0, MAX_RESULT_CHARS)}\n(cut at ${MAX_RESULT_CHARS} characters)` : content, isError: false });

const str = (v: unknown): v is string => typeof v === 'string';
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export async function runTool(ctx: LoopToolContext, name: string, input: unknown): Promise<ToolResult> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fail('The arguments must be a JSON object.');
  const args = input as Record<string, unknown>;
  const verdict = (decide as (p: unknown, n: string, i: unknown, c: string) => { allow: boolean; reason?: string })(ctx.policy, name, args, ctx.workspace);
  if (!verdict.allow) return fail(`Refused by FryDay's guard: ${verdict.reason}`);
  const reads = ctx.policy.readRoots;
  const writes = ctx.policy.writeRoots;
  try {
    switch (name) {
      case 'Read': {
        if (!str(args['file_path'])) return fail('Read needs file_path');
        const image = readImage({ file_path: args['file_path'] }, reads, ctx.workspace);
        if (image) return { content: `The image ${args['file_path']} is attached.`, isError: false, images: [image] };
        return ok(readFile({ file_path: args['file_path'], offset: num(args['offset']), limit: num(args['limit']) }, reads, ctx.workspace));
      }
      case 'Write':
        if (!str(args['file_path']) || !str(args['content'])) return fail('Write needs file_path and content');
        return ok(writeFile({ file_path: args['file_path'], content: args['content'] }, writes, ctx.workspace));
      case 'Edit':
        if (!str(args['file_path']) || !str(args['old_string']) || !str(args['new_string'])) return fail('Edit needs file_path, old_string and new_string');
        return ok(editFile({ file_path: args['file_path'], old_string: args['old_string'], new_string: args['new_string'], replace_all: args['replace_all'] === true }, writes, ctx.workspace));
      case 'Bash':
        if (!str(args['command'])) return fail('Bash needs a command');
        return ok(await bash({ command: args['command'], timeout: num(args['timeout']) }, ctx));
      case 'Glob':
        if (!str(args['pattern'])) return fail('Glob needs a pattern');
        return ok(await glob({ pattern: args['pattern'], path: str(args['path']) ? args['path'] : undefined }, ctx));
      case 'Grep': {
        if (!str(args['pattern'])) return fail('Grep needs a pattern');
        const mode = args['output_mode'];
        return ok(await grep({
          pattern: args['pattern'], path: str(args['path']) ? args['path'] : undefined, glob: str(args['glob']) ? args['glob'] : undefined,
          output_mode: mode === 'content' || mode === 'count' ? mode : 'files_with_matches', '-i': args['-i'] === true, head_limit: num(args['head_limit']),
        }, ctx));
      }
      case 'StructuredOutput':
        return ok('Answer received.');
      default:
        if (name.startsWith('mcp__') && ctx.mcp) return await ctx.mcp.call(name, args);
        return fail(`No tool "${name}" in this run.`);
    }
  } catch (err) {
    if (err instanceof ToolError) return fail(err.message);
    return fail(`The tool failed: ${err instanceof Error ? err.message.slice(0, 300) : String(err)}`);
  }
}
