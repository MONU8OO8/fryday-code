/**
 * Google Gemini through generateContent. The key goes in the x-goog-api-key header, never in
 * the address. The model's own turns are kept exactly as returned (their thought signatures
 * must come back unchanged). Tool schemas are turned into the OpenAPI subset Gemini reads.
 */

import { call, baseUrlFor } from './http.js';
import type { JsonSchema } from '../schema.js';
import { STUB, type Conversation, type Provider, type ProviderOptions, type ToolOutput, type ToolSpec, type Turn } from './types.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

type Part = Record<string, unknown>;
type Content = { role: 'user' | 'model'; parts: Part[] };

/** JSON Schema → Gemini's schema: upper-case types, `nullable` for a null type, no additionalProperties. */
export function toGeminiSchema(s: JsonSchema): JsonSchema {
  const out: JsonSchema = {};
  const type = s['type'];
  const types = (Array.isArray(type) ? type : type ? [type] : []) as string[];
  const real = types.filter((t) => t !== 'null');
  if (real.length) out['type'] = real[0]!.toUpperCase();
  if (types.includes('null')) out['nullable'] = true;
  for (const k of ['description', 'enum', 'minItems', 'maxItems', 'minimum', 'maximum', 'required'] as const) if (s[k] !== undefined) out[k] = s[k];
  if (s['properties'] && typeof s['properties'] === 'object') {
    out['properties'] = Object.fromEntries(Object.entries(s['properties'] as Record<string, JsonSchema>).map(([k, v]) => [k, toGeminiSchema(v)]));
  }
  if (s['items'] && typeof s['items'] === 'object') out['items'] = toGeminiSchema(s['items'] as JsonSchema);
  if (Array.isArray(s['anyOf'])) out['anyOf'] = (s['anyOf'] as JsonSchema[]).map(toGeminiSchema);
  return out;
}

export function gemini(opts: ProviderOptions): Provider {
  const base = baseUrlFor(BASE, opts.baseUrl);
  return {
    id: 'gemini',
    start(system: string, prompt: string, tools: ToolSpec[]): Conversation {
      const contents: Content[] = [{ role: 'user', parts: [{ text: prompt }] }];
      const declarations = tools.map((t) => ({ name: t.name, description: t.description, parameters: toGeminiSchema(t.parameters) }));
      let seq = 0;
      return {
        async next(o = {}) {
          const body: Record<string, unknown> = {
            systemInstruction: { parts: [{ text: system }] },
            contents,
            tools: [{ functionDeclarations: declarations }],
            toolConfig: { functionCallingConfig: o.force ? { mode: 'ANY', allowedFunctionNames: [o.force] } : { mode: 'AUTO' } },
            generationConfig: { maxOutputTokens: opts.maxOutputTokens, ...(opts.effort ? { thinkingConfig: { thinkingLevel: opts.effort.toUpperCase() } } : {}) },
          };
          const url = `${base}/models/${encodeURIComponent(opts.model)}:generateContent`;
          const r = (await call(url, { headers: { 'x-goog-api-key': opts.key }, body }, opts.key)) as {
            candidates?: Array<{ content?: Content; finishReason?: string }>;
            usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; cachedContentTokenCount?: number; thoughtsTokenCount?: number; toolUsePromptTokenCount?: number };
            promptFeedback?: { blockReason?: string };
          };
          const cand = r.candidates?.[0];
          const content: Content = { role: 'model', parts: cand?.content?.parts ?? [] };
          contents.push(content);
          const calls = content.parts.filter((p) => p['functionCall']).map((p) => {
            const fc = p['functionCall'] as Part;
            return { id: typeof fc['id'] === 'string' ? fc['id'] : `gc-${++seq}`, name: String(fc['name']), args: fc['args'] ?? {} };
          });
          const text = content.parts.filter((p) => typeof p['text'] === 'string' && !p['thought']).map((p) => String(p['text'])).join('');
          const u = r.usageMetadata ?? {};
          const cached = u.cachedContentTokenCount ?? 0;
          const reason = cand?.finishReason;
          const turn: Turn = {
            text, calls,
            usage: { input: Math.max(0, (u.promptTokenCount ?? 0) + (u.toolUsePromptTokenCount ?? 0) - cached), output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0), cacheRead: cached },
            stop: calls.length ? 'tool' : reason === 'MAX_TOKENS' ? 'length'
              : r.promptFeedback?.blockReason || ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION'].includes(reason ?? '') ? 'refused' : 'end',
          };
          return turn;
        },
        addResults(results: ToolOutput[]) {
          const parts: Part[] = results.map((res) => ({
            functionResponse: { ...(res.callId.startsWith('gc-') ? {} : { id: res.callId }), name: res.name, response: res.isError ? { error: res.content } : { output: res.content } },
          }));
          for (const im of results.flatMap((r) => r.images ?? [])) parts.push({ inlineData: { mimeType: im.mediaType, data: im.data } });
          contents.push({ role: 'user', parts });
        },
        shrink(keep: number) {
          const responses = contents.flatMap((c) => c.parts.filter((p) => p['functionResponse']));
          for (const p of responses.slice(0, Math.max(0, responses.length - keep))) {
            const fr = p['functionResponse'] as Part;
            fr['response'] = { output: STUB };
          }
        },
      };
    },
  };
}
