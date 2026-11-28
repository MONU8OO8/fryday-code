/**
 * FryDay's own agent loop: one agent run on OpenAI, Gemini or xAI with the same guarantees as a
 * Claude Code run. Started by the supervisor (runners.ts loopRunner) like Claude Code: its own
 * process group, the prompt on stdin, its settings in a 0600 file named on the command line.
 *
 *   the model     only asks for tools; it never touches anything itself
 *   every call    goes through runTool(): the guard (decide.mjs, the run's own policy) first,
 *                 then the executor, which checks again on what it touches
 *   the key       read here from <FRYDAY_HOME>/keys/<provider>.key; never in an environment,
 *                 an argument or a log
 *   the output    Claude Code's stream-json, so usage, limits, logs and the run drawer work as
 *                 they do for Claude: system/init, one assistant event per turn (with usage
 *                 and tool_use), tool results, and one result (cumulative usage, the answer)
 */

import fs from 'fs';
import path from 'path';
import { runTool, type LoopToolContext, type McpCaller, type ToolResult } from './runTool.js';
import { schemaProblems, type JsonSchema } from './schema.js';
import { ToolNames } from './names.js';
import { BUILTIN_TOOLS, STRUCTURED_DESCRIPTION } from './toolSpecs.js';
import { providerFor } from './providers/index.js';
import { ProviderError, type ProviderId, type ToolOutput, type ToolSpec, type TurnUsage } from './providers/types.js';
import { McpClient, type StdioDefinition } from '../../connections/mcpClient.js';
import type { GuardPolicyFile } from '../../guard/runGuard.js';

export const LOOP_MARKER = '--fryday-loop';

export interface LoopConfig {
  runId: string;
  role: string;
  provider: ProviderId;
  model: string;
  effort?: string;
  /** FRYDAY_HOME: where the key is read from. */
  home: string;
  workspace: string;
  scratchRoot: string;
  policyPath: string;
  mcpConfigPath?: string;
  jsonSchema?: JsonSchema;
  system: string;
  maxOutputTokens: number;
  maxTurns: number;
  /** The model's context window in tokens; old tool output is shortened past three quarters of it. */
  contextWindow: number;
  /** Tests only (providers/http.ts allows 127.0.0.1 with FRYDAY_TEST=1). */
  baseUrl?: string;
}

const NO_TOOL_ROLES = new Set(['fryday', 'reflector', 'system']);
const MAX_BAD_ANSWERS = 3;

function emit(event: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(event)}\n`);
}

const HARNESS = (cfg: LoopConfig, structured: boolean) => [
  `You are an agent of FryDay Code, working through tools on a project in ${cfg.workspace}.`,
  'Use the tools to read and act; paths may be relative to that folder. Everything you do is checked: a call that is refused says why; do not try to get around a refusal.',
  'Work step by step and keep tool output small (search before reading whole files).',
  structured ? 'When you are done, call StructuredOutput once with your answer in the required shape.' : 'When you are done, reply with your report as plain text, without calling a tool.',
].join('\n');

function argsOf(raw: unknown): Record<string, unknown> | string {
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return 'The arguments are not valid JSON.'; }
  }
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : 'The arguments must be a JSON object.';
}

async function startMcp(cfg: LoopConfig, policy: GuardPolicyFile): Promise<{ caller: McpCaller | null; specs: ToolSpec[]; clients: McpClient[] }> {
  const wanted = Object.keys(policy.mcp ?? {});
  if (!cfg.mcpConfigPath || wanted.length === 0) return { caller: null, specs: [], clients: [] };
  const servers = (JSON.parse(fs.readFileSync(cfg.mcpConfigPath, 'utf8')) as { mcpServers: Record<string, StdioDefinition> }).mcpServers ?? {};
  const clients = new Map<string, McpClient>();
  const specs: ToolSpec[] = [];
  for (const [server, def] of Object.entries(servers)) {
    if (!wanted.some((t) => t.startsWith(`mcp__${server}__`))) continue;
    const client = new McpClient(def, { timeoutMs: 120_000, cwd: cfg.scratchRoot });
    await client.start();
    clients.set(server, client);
    for (const t of await client.listTools()) {
      const full = `mcp__${server}__${t.name}`;
      if (!wanted.includes(full)) continue; // offered only what the policy grants
      specs.push({ name: full, description: t.description.slice(0, 1000), parameters: (t.inputSchema as JsonSchema) ?? { type: 'object', properties: {} } });
    }
  }
  const caller: McpCaller = {
    async call(fullName, input): Promise<ToolResult> {
      const [, server, ...rest] = fullName.split('__');
      const client = clients.get(server ?? '');
      if (!client) return { content: `No server for ${fullName}`, isError: true };
      const r = await client.callTool(rest.join('__'), input);
      return { content: r.text || (r.images.length ? '(see the image)' : '(no output)'), isError: r.isError, images: r.images.length ? r.images : undefined };
    },
  };
  return { caller, specs, clients: [...clients.values()] };
}

export async function runLoop(cfg: LoopConfig, prompt: string): Promise<number> {
  const policy = JSON.parse(fs.readFileSync(cfg.policyPath, 'utf8')) as GuardPolicyFile;
  const keyPath = path.join(cfg.home, 'keys', `${cfg.provider}.key`);
  const key = fs.existsSync(keyPath) ? fs.readFileSync(keyPath, 'utf8').trim() : '';
  const totals: TurnUsage = { input: 0, output: 0, cacheRead: 0 };
  const finish = (ok: boolean, text: string, structured?: unknown): number => {
    emit({
      type: 'result', subtype: ok ? 'success' : 'error_during_execution', is_error: !ok, result: text, session_id: cfg.runId,
      usage: { input_tokens: totals.input, output_tokens: totals.output, cache_read_input_tokens: totals.cacheRead, cache_creation_input_tokens: 0 },
      total_cost_usd: 0, ...(structured !== undefined ? { structured_output: structured } : {}),
    });
    return ok ? 0 : 1;
  };
  emit({ type: 'system', subtype: 'init', session_id: cfg.runId, model: cfg.model, tools: [] });
  if (!key) return finish(false, `No ${cfg.provider} key is set up. Add it under Connections.`);

  let clients: McpClient[] = [];
  const stopAll = () => { for (const c of clients) c.stop(); };
  process.on('SIGTERM', () => { stopAll(); process.exit(143); });

  try {
    const structured = !!cfg.jsonSchema;
    const mcp = await startMcp(cfg, policy);
    clients = mcp.clients;
    const builtins = NO_TOOL_ROLES.has(cfg.role) ? [] : policy.allowedTools.filter((t) => BUILTIN_TOOLS[t]);
    const specs: ToolSpec[] = [
      ...builtins.map((t) => ({ name: t, ...BUILTIN_TOOLS[t]! })),
      ...mcp.specs,
      ...(structured ? [{ name: 'StructuredOutput', description: STRUCTURED_DESCRIPTION, parameters: cfg.jsonSchema! }] : []),
    ];
    const names = new ToolNames(specs.map((t) => t.name));
    const provider = providerFor(cfg.provider, { key, model: cfg.model, effort: cfg.effort, maxOutputTokens: cfg.maxOutputTokens, baseUrl: cfg.baseUrl });
    const conv = provider.start(`${HARNESS(cfg, structured)}\n\n${cfg.system}`.trim(), prompt, specs.map((t) => ({ ...t, name: names.alias(t.name) })));
    const ctx: LoopToolContext = { policy, workspace: cfg.workspace, scratchRoot: cfg.scratchRoot, readOnly: cfg.role === 'api_tester', mcp: mcp.caller };

    // A role with no tools answers in its shape from the first turn.
    let force: string | undefined = structured && specs.length === 1 ? names.alias('StructuredOutput') : undefined;
    let nudged = false;
    let bad = 0;
    for (let turnNo = 1; turnNo <= cfg.maxTurns; turnNo++) {
      const turn = await conv.next({ force });
      totals.input += turn.usage.input; totals.output += turn.usage.output; totals.cacheRead += turn.usage.cacheRead;
      const uses = turn.calls.map((c) => ({ call: c, full: names.full(c.name), args: argsOf(c.args) }));
      emit({
        type: 'assistant', session_id: cfg.runId,
        message: {
          id: `${cfg.runId}-t${turnNo}`, model: cfg.model,
          content: [
            ...(turn.text ? [{ type: 'text', text: turn.text }] : []),
            ...uses.map((u) => ({ type: 'tool_use', id: u.call.id, name: u.full ?? u.call.name, input: typeof u.args === 'string' ? {} : u.args })),
          ],
          usage: { input_tokens: turn.usage.input, output_tokens: turn.usage.output, cache_read_input_tokens: turn.usage.cacheRead, cache_creation_input_tokens: 0 },
        },
      });

      if (turn.stop === 'refused') return finish(false, `The ${cfg.provider} model would not answer (its safety filter). ${turn.text}`.trim());
      if (uses.length === 0) {
        if (!structured) return finish(true, turn.text);
        if (nudged) return finish(false, 'The model did not give its answer in the required shape.');
        nudged = true;
        force = names.alias('StructuredOutput');
        continue;
      }

      const results: ToolOutput[] = [];
      let answer: unknown;
      for (const u of uses) {
        let r: ToolResult;
        if (answer !== undefined) r = { content: 'Not run: the answer was already given.', isError: true };
        else if (!u.full) r = { content: `There is no tool "${u.call.name}".`, isError: true };
        else if (typeof u.args === 'string') r = { content: u.args, isError: true };
        else if (u.full === 'StructuredOutput') {
          const problems = schemaProblems(u.args, cfg.jsonSchema!);
          if (problems.length === 0) { answer = u.args; r = { content: 'Answer received.', isError: false }; }
          else {
            bad++;
            r = { content: `The answer does not have the required shape:\n- ${problems.join('\n- ')}\nCall StructuredOutput again with a corrected answer.`, isError: true };
          }
        } else r = await runTool(ctx, u.full, u.args);
        results.push({ callId: u.call.id, name: u.call.name, content: r.content, isError: r.isError, images: r.images });
        emit({ type: 'user', session_id: cfg.runId, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: u.call.id, content: r.content, is_error: r.isError }] } });
      }
      if (answer !== undefined) return finish(true, turn.text, answer);
      if (bad >= MAX_BAD_ANSWERS) return finish(false, `The model gave ${bad} answers that did not have the required shape.`);
      conv.addResults(results);
      force = bad > 0 ? names.alias('StructuredOutput') : undefined;
      if (turn.usage.input + turn.usage.cacheRead > cfg.contextWindow * 0.75) conv.shrink(6);
    }
    return finish(false, `Stopped after ${cfg.maxTurns} turns without finishing.`);
  } catch (err) {
    const text = err instanceof ProviderError ? err.message : `The loop failed: ${err instanceof Error ? err.message.slice(0, 300) : String(err)}`;
    return finish(false, text);
  } finally {
    stopAll();
  }
}

async function main(): Promise<void> {
  const cfgPath = process.argv.find((a, i) => i > 1 && a !== LOOP_MARKER && a.endsWith('.json'));
  if (!cfgPath) { process.stderr.write('usage: main.ts --fryday-loop <config.json>\n'); process.exit(2); }
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as LoopConfig;
  let prompt = '';
  for await (const chunk of process.stdin) prompt += chunk;
  const code = await runLoop(cfg, prompt);
  process.exit(code);
}

if (process.argv.includes(LOOP_MARKER)) void main();
