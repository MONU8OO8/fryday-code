/**
 * OpenAI through the Responses API, stateless (store: false): every turn sends the whole
 * history, with the model's own output items (reasoning included) replayed unchanged, as the
 * API asks. Only function tools are sent.
 */

import { call, baseUrlFor } from './http.js';
import { STUB, type Conversation, type Provider, type ProviderOptions, type ToolOutput, type ToolSpec, type Turn } from './types.js';

const BASE = 'https://api.openai.com/v1';

type Item = Record<string, unknown>;

export function openai(opts: ProviderOptions): Provider {
  const base = baseUrlFor(BASE, opts.baseUrl);
  return {
    id: 'openai',
    start(system: string, prompt: string, tools: ToolSpec[]): Conversation {
      const input: Item[] = [{ role: 'user', content: prompt }];
      const fnTools = tools.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: t.parameters, strict: false }));
      return {
        async next(o = {}) {
          const body: Record<string, unknown> = {
            model: opts.model, instructions: system, input, tools: fnTools, store: false, parallel_tool_calls: false,
            max_output_tokens: opts.maxOutputTokens,
            ...(o.force ? { tool_choice: { type: 'function', name: o.force } } : {}),
            ...(opts.effort ? { reasoning: { effort: opts.effort } } : {}),
          };
          const r = (await call(`${base}/responses`, { headers: { authorization: `Bearer ${opts.key}` }, body }, opts.key)) as {
            output?: Item[]; status?: string; incomplete_details?: { reason?: string };
            usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number } };
          };
          const output = r.output ?? [];
          input.push(...output);
          const calls = output.filter((i) => i['type'] === 'function_call').map((i) => ({ id: String(i['call_id']), name: String(i['name']), args: i['arguments'] }));
          const text = output.filter((i) => i['type'] === 'message')
            .flatMap((i) => ((i['content'] as Item[] | undefined) ?? []).filter((c) => c['type'] === 'output_text').map((c) => String(c['text'] ?? '')))
            .join('\n');
          const refused = output.some((i) => i['type'] === 'message' && ((i['content'] as Item[] | undefined) ?? []).some((c) => c['type'] === 'refusal'));
          // input_tokens counts the cached part too (as chat completions' prompt_tokens does); provider-smoke checks it.
          const cached = r.usage?.input_tokens_details?.cached_tokens ?? 0;
          const turn: Turn = {
            text, calls,
            usage: { input: Math.max(0, (r.usage?.input_tokens ?? 0) - cached), output: r.usage?.output_tokens ?? 0, cacheRead: cached },
            stop: calls.length ? 'tool' : refused ? 'refused' : r.status === 'incomplete' && r.incomplete_details?.reason === 'max_output_tokens' ? 'length' : 'end',
          };
          return turn;
        },
        addResults(results: ToolOutput[]) {
          for (const res of results) {
            const output = res.images?.length
              ? [{ type: 'input_text', text: res.content }, ...res.images.map((im) => ({ type: 'input_image', image_url: `data:${im.mediaType};base64,${im.data}` }))]
              : res.content;
            input.push({ type: 'function_call_output', call_id: res.callId, output });
          }
        },
        shrink(keep: number) {
          const outs = input.filter((i) => i['type'] === 'function_call_output');
          for (const i of outs.slice(0, Math.max(0, outs.length - keep))) i['output'] = STUB;
        },
      };
    },
  };
}
