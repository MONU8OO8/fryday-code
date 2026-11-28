/**
 * xAI Grok through its OpenAI-compatible chat completions. Only function tools are sent; no
 * search parameters are ever set, so no server-side search runs.
 */

import { call, baseUrlFor } from './http.js';
import { STUB, type Conversation, type Provider, type ProviderOptions, type ToolOutput, type ToolSpec, type Turn } from './types.js';

const BASE = 'https://api.x.ai/v1';

type Msg = Record<string, unknown>;

export function xai(opts: ProviderOptions): Provider {
  const base = baseUrlFor(BASE, opts.baseUrl);
  return {
    id: 'xai',
    start(system: string, prompt: string, tools: ToolSpec[]): Conversation {
      const messages: Msg[] = [{ role: 'system', content: system }, { role: 'user', content: prompt }];
      const fnTools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
      return {
        async next(o = {}) {
          const body: Record<string, unknown> = {
            model: opts.model, messages, tools: fnTools, parallel_tool_calls: false, max_tokens: opts.maxOutputTokens,
            ...(o.force ? { tool_choice: { type: 'function', function: { name: o.force } } } : {}),
            ...(opts.effort ? { reasoning_effort: opts.effort } : {}),
          };
          const r = (await call(`${base}/chat/completions`, { headers: { authorization: `Bearer ${opts.key}` }, body }, opts.key)) as {
            choices?: Array<{ message?: Msg; finish_reason?: string }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
          };
          const choice = r.choices?.[0];
          const message = choice?.message ?? { role: 'assistant', content: '' };
          messages.push(message);
          const calls = ((message['tool_calls'] as Msg[] | undefined) ?? []).map((c) => {
            const fn = (c['function'] ?? {}) as Msg;
            return { id: String(c['id']), name: String(fn['name']), args: fn['arguments'] };
          });
          const cached = r.usage?.prompt_tokens_details?.cached_tokens ?? 0;
          const turn: Turn = {
            text: typeof message['content'] === 'string' ? message['content'] : '',
            calls,
            usage: { input: Math.max(0, (r.usage?.prompt_tokens ?? 0) - cached), output: r.usage?.completion_tokens ?? 0, cacheRead: cached },
            stop: calls.length ? 'tool' : choice?.finish_reason === 'length' ? 'length' : choice?.finish_reason === 'content_filter' ? 'refused' : 'end',
          };
          return turn;
        },
        addResults(results: ToolOutput[]) {
          for (const res of results) messages.push({ role: 'tool', tool_call_id: res.callId, content: res.content });
          const images = results.flatMap((r) => r.images ?? []);
          if (images.length) {
            messages.push({ role: 'user', content: [{ type: 'text', text: 'Screenshots from the tool calls above:' }, ...images.map((im) => ({ type: 'image_url', image_url: { url: `data:${im.mediaType};base64,${im.data}` } }))] });
          }
        },
        shrink(keep: number) {
          const outs = messages.filter((m) => m['role'] === 'tool');
          for (const m of outs.slice(0, Math.max(0, outs.length - keep))) m['content'] = STUB;
        },
      };
    },
  };
}
