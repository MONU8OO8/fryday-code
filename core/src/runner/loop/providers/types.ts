/**
 * What FryDay's agent loop needs from a model provider, whichever it is: start a conversation
 * with a system prompt, the task and the tools, take one turn, give tool results back. Each
 * adapter keeps the provider's own history format, so nothing is lost between turns.
 */

import type { JsonSchema } from '../schema.js';

export type ProviderId = 'openai' | 'gemini' | 'xai';

/** A tool as the provider sees it: always a plain function, never a provider-side tool. */
export interface ToolSpec { name: string; description: string; parameters: JsonSchema }

export interface TurnUsage {
  /** Prompt tokens not read from the provider's cache. */
  input: number;
  output: number;
  cacheRead: number;
}

export interface ToolCall { id: string; name: string; args: unknown }

export interface Turn {
  text: string;
  calls: ToolCall[];
  usage: TurnUsage;
  /** end: the model finished; tool: it asked for tools; length: it ran out of output room; refused: the provider would not answer. */
  stop: 'end' | 'tool' | 'length' | 'refused';
}

export interface ToolOutput { callId: string; name: string; content: string; isError: boolean; images?: Array<{ mediaType: string; data: string }> }

export interface Conversation {
  /** One model turn. `force` makes the model call that tool (a structured answer). */
  next(opts?: { force?: string }): Promise<Turn>;
  addResults(results: ToolOutput[]): void;
  /** Replace old tool results with a short stub, keeping the last `keep`, to stay within the model's window. */
  shrink(keep: number): void;
}

export interface ProviderOptions {
  key: string;
  model: string;
  effort?: string;
  maxOutputTokens: number;
  /** Tests only: a stub server on 127.0.0.1 (providers/http.ts checks it). */
  baseUrl?: string;
}

export interface Provider {
  id: ProviderId;
  start(system: string, prompt: string, tools: ToolSpec[]): Conversation;
}

/** A failure the loop reports in words the pipeline understands (retry.ts reads "provider_busy"). */
export class ProviderError extends Error {
  constructor(readonly kind: 'busy' | 'key' | 'quota' | 'bad_request' | 'other', message: string) { super(message); }
}

export const STUB = '(earlier tool output removed to keep within the model\'s window; ask again if you need it)';
