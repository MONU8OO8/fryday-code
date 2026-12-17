/**
 * One core per state folder. Two would both recover the same interrupted tasks, follow the same
 * agents and write the same database.
 *
 * The claim is an exclusive SQLite lock on a small file, held while this process lives. The
 * operating system lets go of it when the process ends, however it ends, so there is never a
 * stale claim to clean up and no process id to trust.
 */

import fs from 'fs';
import net from 'net';
import path from 'path';
import Database from 'better-sqlite3';

export interface RunningInstance { pid: number; port: number }
export type Claim = { ok: true; release: () => void } | { ok: false; running: RunningInstance | null };

const lockPath = (home: string) => path.join(home, 'core.lock');
const infoPath = (home: string) => path.join(home, 'core.json');

/** Claim the state folder for this process, or say who has it. */
export function claimInstance(home: string): Claim {
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const db = new Database(lockPath(home), { timeout: 0 });
  try {
    db.exec('BEGIN EXCLUSIVE');
  } catch (err) {
    db.close();
    if ((err as { code?: string }).code?.startsWith('SQLITE_BUSY')) return { ok: false, running: readInstance(home) };
    throw err;
  }
  held = db;
  return { ok: true, release: () => { if (held === db) held = null; db.close(); } };
}

/** Kept for the life of the process: a collected handle would let go of the claim. */
let held: Database.Database | null = null;

/** Where this core can be reached, for a second start to open. Only a hint: the lock decides. */
export function recordInstance(home: string, info: RunningInstance): void {
  fs.writeFileSync(infoPath(home), `${JSON.stringify(info)}\n`, { mode: 0o600 });
}

export function readInstance(home: string): RunningInstance | null {
  try {
    const v = JSON.parse(fs.readFileSync(infoPath(home), 'utf8')) as Partial<RunningInstance>;
    return Number.isInteger(v.pid) && Number.isInteger(v.port) ? { pid: v.pid!, port: v.port! } : null;
  } catch {
    return null;
  }
}

/** Whether core could listen here. Any failure to listen other than a taken port is left for listen() to report. */
export function portIsFree(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', (err: NodeJS.ErrnoException) => resolve(err.code !== 'EADDRINUSE'));
    probe.listen(port, host, () => probe.close(() => resolve(true)));
  });
}
