/**
 * Starting FryDay Code. Before anything else is loaded, this process claims the state folder and
 * checks that its port is free (instance.ts): starting core also recovers interrupted work, which
 * must never happen beside a core that is doing that work.
 *
 * Started a second time, it opens the one already running and leaves.
 */

import { getConfig } from './config.js';
import { browserHost } from './platform.js';
import { claimInstance, portIsFree, recordInstance, type RunningInstance } from './instance.js';
import { fetchLaunchLink, openInBrowser, shouldOpenBrowser } from './cli/open.js';

async function showRunning(other: RunningInstance | null): Promise<number> {
  const cfg = getConfig();
  const port = other?.port ?? cfg.port;
  const base = `http://${browserHost(cfg.host)}:${port}`;
  const link = await fetchLaunchLink(base, cfg.coreSecret);
  if (!link.ok) {
    console.error(`[fryday-core] Another FryDay Code${other ? ` (process ${other.pid})` : ''} is using ${cfg.home}, but it does not answer on ${base}. It may still be starting; otherwise stop it and start again.`);
    return 1;
  }
  console.log(`[fryday-core] Already running on ${base}; nothing new was started.`);
  const opened = shouldOpenBrowser() && openInBrowser(link.url);
  console.log(opened ? '[fryday-core] Opened it in your browser.' : `[fryday-core] Open (one-time link, valid 15 minutes): ${link.url}`);
  return 0;
}

async function start(): Promise<void> {
  const cfg = getConfig();
  const claim = claimInstance(cfg.home);
  if (!claim.ok) process.exit(await showRunning(claim.running));
  if (!(await portIsFree(cfg.port, cfg.host))) {
    console.error(`[fryday-core] Port ${cfg.port} is used by another program. Stop it, or choose another port: FRYDAY_PORT=${cfg.port + 1} npm start`);
    process.exit(1);
  }
  recordInstance(cfg.home, { pid: process.pid, port: cfg.port });
  await import('./core.js');
}

start().catch((err) => {
  console.error('[fryday-core] could not start:', err);
  process.exit(1);
});
