/**
 * What past changes touched. A commit message is a person saying in plain words what a change was
 * about, beside the exact list of files it took: the closest thing there is to a solved example of
 * the next task. Searched by the message, it finds files that share no word with the task.
 *
 * Read from git's log on the production commit, as data. Only the first line, the date and the
 * paths are kept; never who wrote it.
 */

import { spawn } from 'child_process';
import { redactSecrets } from '../../secretPatterns.js';
import { indexDb } from './store.js';
import { wordsOf } from './words.js';

const MAX_COMMITS = 3000;
/** A commit that touches this many files is a move or a format run; it says little about any of them. */
const MAX_FILES_PER_COMMIT = 25;
const TIMEOUT_MS = 60_000;

interface PastCommit { at: number; subject: string; files: string[] }

function readLog(repoPath: string, sha: string): Promise<PastCommit[]> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['-C', repoPath, '-c', 'core.hooksPath=/dev/null', '-c', 'core.quotePath=false', 'log', sha, '--no-merges', '--no-renames', '-n', String(MAX_COMMITS), '--name-only', '--format=%x00%ct %s'], {
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' }, stdio: ['ignore', 'pipe', 'ignore'],
    });
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => child.kill('SIGKILL'), TIMEOUT_MS);
    child.stdout.on('data', (c: Buffer) => chunks.push(c));
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) { reject(new Error('git log failed')); return; }
      resolve(Buffer.concat(chunks).toString('utf8').split('\0').slice(1).flatMap((entry) => {
        const [head = '', ...rest] = entry.split('\n');
        const space = head.indexOf(' ');
        const files = rest.map((l) => l.trim()).filter(Boolean);
        const subject = redactSecrets(head.slice(space + 1).trim()).slice(0, 200);
        return subject && files.length > 0 && files.length <= MAX_FILES_PER_COMMIT ? [{ at: Number(head.slice(0, space)) || 0, subject, files }] : [];
      }));
    });
  });
}

export function historyIsCurrent(projectId: string, sha: string): boolean {
  return (indexDb().prepare('SELECT sha FROM history_state WHERE project_id = ?').get(projectId) as { sha: string } | undefined)?.sha === sha;
}

/** Forget a project's past commits. */
export function forgetHistory(projectId: string): void {
  const db = indexDb();
  db.prepare('DELETE FROM commit_words WHERE rowid IN (SELECT id FROM commits WHERE project_id = ?)').run(projectId);
  db.prepare('DELETE FROM commits WHERE project_id = ?').run(projectId);
  db.prepare('DELETE FROM history_state WHERE project_id = ?').run(projectId);
}

/** Keep the project's past commits up to the production commit. A log that cannot be read is no error: search has its other ways. */
export async function indexHistory(projectId: string, repoPath: string, sha: string): Promise<void> {
  let log: PastCommit[];
  try { log = await readLog(repoPath, sha); } catch { return; }
  const db = indexDb();
  db.transaction(() => {
    forgetHistory(projectId);
    const commit = db.prepare('INSERT INTO commits (project_id, at, subject) VALUES (?, ?, ?)');
    const file = db.prepare('INSERT OR IGNORE INTO commit_files (commit_id, path) VALUES (?, ?)');
    const words = db.prepare('INSERT INTO commit_words (rowid, subject) VALUES (?, ?)');
    for (const c of log) {
      const id = Number(commit.run(projectId, c.at, c.subject).lastInsertRowid);
      for (const f of c.files) file.run(id, f);
      words.run(id, wordsOf(c.subject));
    }
    db.prepare('INSERT INTO history_state (project_id, sha) VALUES (?, ?)').run(projectId, sha);
  })();
}

export interface PastChange { subject: string; at: number; files: string[] }

/**
 * Past commits whose message is closest to the query, best first. `before` (seconds) leaves out
 * that moment and later: the benchmark asks about a commit without showing it the answer.
 */
export function likeChanges(projectId: string, ftsQuery: string, limit: number, before?: number): PastChange[] {
  if (!ftsQuery) return [];
  const db = indexDb();
  const rows = db.prepare(`
    SELECT c.id, c.subject, c.at FROM commit_words JOIN commits c ON c.id = commit_words.rowid
    WHERE commit_words MATCH ? AND c.project_id = ? AND c.at < ? ORDER BY bm25(commit_words) LIMIT ?
  `).all(ftsQuery, projectId, before ?? Number.MAX_SAFE_INTEGER, limit) as Array<{ id: number; subject: string; at: number }>;
  const files = db.prepare('SELECT path FROM commit_files WHERE commit_id = ?');
  return rows.map((r) => ({ subject: r.subject, at: r.at, files: (files.all(r.id) as Array<{ path: string }>).map((f) => f.path) }));
}
