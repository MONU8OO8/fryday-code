/**
 * Agent engines.
 * GET    /api/runners             — each engine: what it guarantees, which roles may use it, and
 *                                   whether it can run on this Mac now
 * PUT    /api/runners/cursor/key  — { key }: the owner's Cursor API key (owner at the UI only; never returned)
 * DELETE /api/runners/cursor/key  — forget it (owner at the UI only)
 * PUT    /api/runners/providers/:provider/key    — { key }: an OpenAI, Gemini or xAI key (owner at the UI only; never returned)
 * DELETE /api/runners/providers/:provider/key    — forget it (owner at the UI only)
 * POST   /api/runners/providers/:provider/check  — ask the provider which models the key may use (owner at the UI only)
 */

import { Router, type Response } from 'express';
import { RUNNERS, RunnerConfigError, cursorBin, cursorKeySet, removeCursorKey, saveCursorKey } from '../runner/runners.js';
import { KeyError, PROVIDER_LABEL, checkProviderKey, providerKeySet, removeProviderKey, saveProviderKey } from '../runner/keys.js';
import { PROVIDERS } from '../runner/loop/providers/index.js';
import { ProviderError, type ProviderId } from '../runner/loop/providers/types.js';
import { fail } from './respond.js';

export const runnersRouter = Router();

function ownerOnly(res: Response, what = 'the Cursor key'): boolean {
  if (res.locals['authVia'] === 'cookie') return true;
  res.status(403).json({ error: `Set ${what} in the FryDay Code UI` });
  return false;
}

/** The provider named in the address, or a 404 for anything else. */
function providerOf(raw: string | undefined, res: Response): ProviderId | null {
  if (raw && (PROVIDERS as string[]).includes(raw)) return raw as ProviderId;
  fail(res, 404, 'No such provider');
  return null;
}

function view() {
  return {
    runners: Object.values(RUNNERS).map((r) => {
      const a = r.available();
      return { id: r.id, label: r.label, caps: r.caps, available: a.ok, why: a.why ?? null };
    }),
    cursor: { installed: cursorBin() !== null, keySet: cursorKeySet() },
    providers: PROVIDERS.map((id) => ({ id, ...PROVIDER_LABEL[id], keySet: providerKeySet(id) })),
  };
}

runnersRouter.get('/', (_req, res) => {
  res.json(view());
});

runnersRouter.put('/cursor/key', (req, res) => {
  if (!ownerOnly(res)) return;
  try {
    saveCursorKey(req.body?.key);
    res.json(view());
  } catch (err) {
    if (!(err instanceof RunnerConfigError)) throw err;
    res.status(400).json({ error: err.message });
  }
});

runnersRouter.delete('/cursor/key', (_req, res) => {
  if (!ownerOnly(res)) return;
  removeCursorKey();
  res.json(view());
});

runnersRouter.put('/providers/:provider/key', (req, res) => {
  if (!ownerOnly(res, 'a provider key')) return;
  const p = providerOf(req.params['provider'], res);
  if (!p) return;
  try {
    saveProviderKey(p, req.body?.key);
    res.json(view());
  } catch (err) {
    if (!(err instanceof KeyError)) throw err;
    fail(res, 400, err.message);
  }
});

runnersRouter.delete('/providers/:provider/key', (req, res) => {
  if (!ownerOnly(res, 'a provider key')) return;
  const p = providerOf(req.params['provider'], res);
  if (!p) return;
  removeProviderKey(p);
  res.json(view());
});

runnersRouter.post('/providers/:provider/check', async (req, res) => {
  if (!ownerOnly(res, 'a provider key')) return;
  const p = providerOf(req.params['provider'], res);
  if (!p) return;
  try {
    const testing = process.env['FRYDAY_TEST'] === '1';
    res.json({ ok: true, models: await checkProviderKey(p, testing ? process.env['FRYDAY_LOOP_BASE_URL'] : undefined) });
  } catch (err) {
    if (err instanceof KeyError) { fail(res, 409, err.message); return; }
    if (err instanceof ProviderError) { fail(res, err.kind === 'key' ? 400 : 502, err.message); return; }
    throw err;
  }
});
