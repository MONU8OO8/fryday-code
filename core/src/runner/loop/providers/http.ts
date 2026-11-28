/**
 * The only way the agent loop talks to a provider: a POST or GET to the provider's own fixed
 * address. Redirects are refused (a key header must never follow one to another host). A
 * provider that says it is busy is given one short wait when it names one (Retry-After, at most
 * 10 s); after that its answer is a ProviderError the pipeline turns into its usual retry.
 */

import { ProviderError } from './types.js';

const REQUEST_MS = 10 * 60_000;
const MAX_WAIT_MS = 10_000;
const KEY_SHAPE = /\b(sk-[A-Za-z0-9_-]{8,}|xai-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{20,})\b/g;

/** Error text safe to show: no key-like strings, nothing long. */
export function safeText(text: string, key?: string): string {
  let t = text.replace(KEY_SHAPE, '[key]');
  if (key) t = t.split(key).join('[key]');
  t = t.replace(/\s+/g, ' ').trim();
  return t.length > 200 ? `${t.slice(0, 199)}…` : t;
}

/**
 * The address to use. Fixed per provider; only a test may point it at a stub, and only on
 * 127.0.0.1 over plain http with FRYDAY_TEST=1 set in the loop's own process.
 */
export function baseUrlFor(fixed: string, override: string | undefined): string {
  if (!override) return fixed;
  const u = new URL(override);
  if (process.env['FRYDAY_TEST'] !== '1' || u.protocol !== 'http:' || u.hostname !== '127.0.0.1') {
    throw new ProviderError('other', 'a provider address other than its own is only allowed for a local test stub');
  }
  return override.replace(/\/$/, '');
}

const NO_RETRY_429 = /credit_balance_exhausted|spend_limit|usage_limit_exceeded|insufficient_quota|billing/i;

export async function call(url: string, init: { method?: 'GET' | 'POST'; headers: Record<string, string>; body?: unknown }, key: string): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: init.method ?? 'POST',
        headers: { 'content-type': 'application/json', ...init.headers },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_MS),
      });
    } catch (err) {
      throw new ProviderError('busy', `API Error: network provider_busy (${safeText(err instanceof Error ? err.message : String(err), key)})`);
    }
    const text = await res.text();
    if (res.ok) {
      try { return JSON.parse(text); } catch { throw new ProviderError('other', 'the provider answered with something that is not JSON'); }
    }
    const said = safeText(text, key);
    if (res.status === 401 || res.status === 403) throw new ProviderError('key', `API Error: ${res.status} the provider refused the key (${said})`);
    if (res.status === 429 && NO_RETRY_429.test(text)) // No status in the words: retry.ts would read a 429 as busy, and waiting does not refill an account.
      throw new ProviderError('quota', `API Error: the account is out of credit or over its spending limit (${said})`);
    if (res.status === 429 || res.status >= 500) {
      const wait = Number(res.headers.get('retry-after')) * 1000;
      if (attempt === 0 && wait > 0 && wait <= MAX_WAIT_MS) { await new Promise((r) => setTimeout(r, wait)); continue; }
      throw new ProviderError('busy', `API Error: ${res.status} provider_busy (${said})`);
    }
    throw new ProviderError('bad_request', `API Error: ${res.status} (${said})`);
  }
}
