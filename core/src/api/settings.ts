/**
 * Settings API.
 * GET /api/settings — current settings, the defaults, and the choices the UI may offer
 * PUT /api/settings — change some settings ({ roles: { coder: { model, tokenLimit } }, taskTokenLimit, … })
 */

import { Router } from 'express';
import { sseEmit } from './events.js';
import { getSettings, updateSettings, defaultSettings, SettingsError, MODELS, EFFORTS, ROLES, CURSOR_ROLES, LOOP_PROVIDERS } from '../settings.js';
import { PROVIDER_LABEL, providerKeySet } from '../runner/keys.js';

export const settingsRouter = Router();

settingsRouter.get('/', (_req, res) => {
  res.json({
    settings: getSettings(),
    defaults: defaultSettings(),
    models: MODELS,
    efforts: EFFORTS,
    roles: ROLES,
    // Roles that may run on the Cursor CLI: read-only ones only.
    cursorRoles: CURSOR_ROLES,
    // The agent loop's providers, and whether the owner has set each one's key (never the key).
    loopProviders: LOOP_PROVIDERS.map((id) => ({ id, ...PROVIDER_LABEL[id], keySet: providerKeySet(id) })),
    // When set, this environment variable forces one model for every agent.
    modelOverride: process.env.FRYDAY_MODEL || null,
  });
});

settingsRouter.put('/', (req, res) => {
  try {
    const settings = updateSettings(req.body);
    sseEmit({ type: 'settings_updated' });
    res.json({ settings });
  } catch (err) {
    if (!(err instanceof SettingsError)) throw err;
    res.status(400).json({ error: err.message });
  }
});
