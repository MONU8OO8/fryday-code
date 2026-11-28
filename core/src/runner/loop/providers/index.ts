/** The provider for a run, by id. */

import { openai } from './openai.js';
import { gemini } from './gemini.js';
import { xai } from './xai.js';
import type { Provider, ProviderId, ProviderOptions } from './types.js';

export const PROVIDERS: ProviderId[] = ['openai', 'gemini', 'xai'];

export function providerFor(id: ProviderId, opts: ProviderOptions): Provider {
  if (id === 'openai') return openai(opts);
  if (id === 'gemini') return gemini(opts);
  if (id === 'xai') return xai(opts);
  throw new Error(`unknown provider ${String(id)}`);
}
