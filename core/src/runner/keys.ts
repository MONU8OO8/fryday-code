/**
 * The owner's API keys for the agent loop's providers. One file each, <FRYDAY_HOME>/keys/<provider>.key,
 * readable by the owner only. A key is set and removed by the owner at the UI (api/runners.ts),
 * never returned by any route, never put in an agent's environment: the loop process reads its
 * own key from the file (runner/loop/main.ts), and the shell's sandbox cannot read the folder.
 *
 * "Check" asks the provider which models the key can use: core's own request to the provider's
 * fixed address; the answer gives the model ids the Settings page suggests.
 */

import fs from 'fs';
import path from 'path';
import { getConfig } from '../config.js';
import type { ProviderId } from './loop/providers/types.js';
import { call, baseUrlFor } from './loop/providers/http.js';

export const PROVIDER_LABEL: Record<ProviderId, { name: string; company: string }> = {
  openai: { name: 'OpenAI (GPT)', company: 'OpenAI' },
  gemini: { name: 'Google Gemini', company: 'Google' },
  xai: { name: 'xAI Grok', company: 'xAI' },
};

export class KeyError extends Error {}

const keysDir = () => path.join(getConfig().home, 'keys');
const keyFile = (p: ProviderId) => path.join(keysDir(), `${p}.key`);

export function providerKeySet(p: ProviderId): boolean {
  try { return fs.readFileSync(keyFile(p), 'utf8').trim().length > 0; } catch { return false; }
}

export function saveProviderKey(p: ProviderId, raw: unknown): void {
  const key = typeof raw === 'string' ? raw.trim() : '';
  if (key.length < 20 || key.length > 400 || /\s/.test(key)) throw new KeyError(`That does not look like a ${PROVIDER_LABEL[p].name} API key`);
  fs.mkdirSync(keysDir(), { recursive: true, mode: 0o700 });
  fs.chmodSync(keysDir(), 0o700);
  fs.writeFileSync(keyFile(p), `${key}\n`, { mode: 0o600 });
  fs.chmodSync(keyFile(p), 0o600);
}

export function removeProviderKey(p: ProviderId): void {
  fs.rmSync(keyFile(p), { force: true });
}

const MODELS_URL: Record<ProviderId, string> = {
  openai: 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  xai: 'https://api.x.ai/v1',
};

/** Ask the provider which models this key may use. Throws ProviderError with a safe message when it cannot. */
export async function checkProviderKey(p: ProviderId, baseUrl?: string): Promise<string[]> {
  if (!providerKeySet(p)) throw new KeyError(`No ${PROVIDER_LABEL[p].name} key is set up`);
  const key = fs.readFileSync(keyFile(p), 'utf8').trim();
  const base = baseUrlFor(MODELS_URL[p], baseUrl);
  const headers: Record<string, string> = p === 'gemini' ? { 'x-goog-api-key': key } : { authorization: `Bearer ${key}` };
  const answer = (await call(`${base}/models`, { method: 'GET', headers }, key)) as { data?: Array<{ id?: unknown }>; models?: Array<{ name?: unknown; supportedGenerationMethods?: unknown }> };
  const ids = p === 'gemini'
    ? (answer.models ?? []).filter((m) => !Array.isArray(m.supportedGenerationMethods) || m.supportedGenerationMethods.includes('generateContent')).map((m) => String(m.name ?? '').replace(/^models\//, ''))
    : (answer.data ?? []).map((m) => String(m.id ?? ''));
  return ids.filter(Boolean).sort().slice(0, 200);
}
