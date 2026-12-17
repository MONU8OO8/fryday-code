/**
 * How well code search finds the right files, measured on the owner's own projects. Free: no
 * agent runs and nothing leaves the machine.
 *
 *   npm run search-bench                       every indexed project, 40 questions each
 *   npm run search-bench -- --per-project 80 --projects shop,api --save baseline
 *
 * A question is a past commit's message; the right answer is the files that commit changed. The
 * index holds today's code, so a score is for comparing one version of search with another, not
 * a promise about a new task. Past commits are searched only up to the one asked about. Works on a copy of the index: the real one is only read.
 *
 *   found@k    how much of the right answer is among the first k files returned
 *   first      1 / position of the first right file (mean reciprocal rank)
 *   in pack    how much of the right answer fits the Builder's token budget
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import Database from 'better-sqlite3';
import { loadConfig } from '../src/config';

const arg = (name: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const live = loadConfig().home;
const out = path.join(live, 'search-bench');
const PER_PROJECT = Number(arg('--per-project') ?? 40);
const ONLY = arg('--projects')?.split(',');
const SAVE = arg('--save');
/** A folder holding index.db and fryday.db to use as they are, instead of copying the real ones. */
const USE = arg('--use');
/** Other weights to try: --weights keyword=1,meaning=0,history=0,graph=0 */
const WEIGHTS = Object.fromEntries((arg('--weights') ?? '').split(',').filter(Boolean).map((w) => [w.split('=')[0], Number(w.split('=')[1])]));
const work = USE ?? path.join(out, 'copy');

async function copyLive(): Promise<void> {
  if (USE) return;
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  for (const f of ['index.db', 'fryday.db']) {
    const db = new Database(path.join(live, f), { readonly: true });
    await db.backup(path.join(work, f));
    db.close();
  }
}

interface Question { project: string; text: string; files: string[]; at: number }

/** Commit messages that say what they are about, with the files they changed that still exist. */
function questions(project: string, repo: string, ref: string, files: Set<string>): Question[] {
  const raw = execFileSync('git', ['-C', repo, '-c', 'core.hooksPath=/dev/null', 'log', ref, '--no-merges', '-n', '1500', '--name-only', '--format=%x00%ct %s'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  const seen = new Set<string>();
  const list: Question[] = [];
  for (const entry of raw.split('\0').slice(1)) {
    const [head = '', ...rest] = entry.split('\n');
    const at = Number(head.slice(0, head.indexOf(' ')));
    const subject = head.slice(head.indexOf(' ') + 1);
    const text = subject.replace(/^\w+(\([^)]*\))?!?:\s*/, '').replace(/\(#\d+\)|[A-Z]{2,}-\d+/g, '').trim();
    const changed = rest.map((s) => s.trim()).filter(Boolean);
    const right = changed.filter((f) => files.has(f));
    if (text.split(/\s+/).length < 4 || seen.has(text.toLowerCase())) continue;
    if (/^(merge|revert|bump|release|version|wip)\b/i.test(text) || changed.length > 8 || right.length === 0) continue;
    seen.add(text.toLowerCase());
    list.push({ project, text, files: right, at });
  }
  // Spread over the history, not only the latest work; the same questions every run.
  const step = Math.max(1, list.length / PER_PROJECT);
  return Array.from({ length: Math.min(PER_PROJECT, list.length) }, (_, i) => list[Math.floor(i * step)]!);
}

interface Score { n: number; at5: number; at10: number; at20: number; first: number; pack: number; ms: number[] }
const zero = (): Score => ({ n: 0, at5: 0, at10: 0, at20: 0, first: 0, pack: 0, ms: [] });
const pct = (x: number) => `${(x * 100).toFixed(1)}%`.padStart(7);

async function main(): Promise<number> {
  await copyLive();
  process.env['FRYDAY_INDEX_DB'] = path.join(work, 'index.db');
  process.env['FRYDAY_DB'] = path.join(work, 'fryday.db');
  const { initDb } = await import('../src/db/db');
  const { listRepos } = await import('../src/registry/registry');
  const { indexDb } = await import('../src/knowledge/index/store');
  const { indexState } = await import('../src/knowledge/index/indexer');
  const { search } = await import('../src/knowledge/index/retrieve');
  initDb(process.env['FRYDAY_DB']!);
  const total = zero();
  const rows: Array<{ project: string; score: Score }> = [];
  let meaning = false;
  for (const repo of listRepos()) {
    const state = indexState(repo.id);
    if (!state?.sha || (ONLY && !ONLY.includes(repo.id))) continue;
    const files = new Set((indexDb().prepare('SELECT path FROM files WHERE project_id = ?').all(repo.id) as Array<{ path: string }>).map((f) => f.path));
    let asked: Question[];
    try { asked = questions(repo.id, repo.localPath, state.sha, files); } catch { continue; }
    if (asked.length < 5) continue;
    const score = zero();
    for (const q of asked) {
      const t = performance.now();
      const ranked = await search({ projectId: repo.id, query: q.text, budget: 1_000_000, maxPieces: 60, historyBefore: q.at, weights: WEIGHTS });
      score.ms.push(performance.now() - t);
      const packed = await search({ projectId: repo.id, query: q.text, budget: 8000, historyBefore: q.at, weights: WEIGHTS });
      meaning ||= ranked.byMeaning;
      const order = [...new Set(ranked.pieces.map((p) => p.path))];
      const right = new Set(q.files);
      const found = (k: number) => order.slice(0, k).filter((f) => right.has(f)).length / Math.min(right.size, k);
      const at = order.findIndex((f) => right.has(f));
      score.n++;
      score.at5 += found(5); score.at10 += found(10); score.at20 += found(20);
      score.first += at < 0 ? 0 : 1 / (at + 1);
      score.pack += new Set(packed.pieces.map((p) => p.path).filter((f) => right.has(f))).size / right.size;
    }
    rows.push({ project: repo.id, score });
    total.n += score.n; total.ms.push(...score.ms);
    for (const k of ['at5', 'at10', 'at20', 'first', 'pack'] as const) total[k] += score[k];
  }
  if (total.n === 0) { console.error('No indexed project with enough history to measure.'); return 1; }
  const line = (name: string, s: Score) => {
    const ms = [...s.ms].sort((a, b) => a - b);
    return `${name.padEnd(32)} ${String(s.n).padStart(4)} ${pct(s.at5 / s.n)} ${pct(s.at10 / s.n)} ${pct(s.at20 / s.n)} ${(s.first / s.n).toFixed(3).padStart(7)} ${pct(s.pack / s.n)} ${`${ms[Math.floor(ms.length / 2)]!.toFixed(0)}/${ms[Math.floor(ms.length * 0.95)]!.toFixed(0)}`.padStart(9)}`;
  };
  console.log(`search: keyword${meaning ? ' + meaning' : ' only'}\n`);
  console.log(`${'project'.padEnd(32)}    n found@5      @10     @20   first in pack  ms 50/95`);
  for (const r of rows) console.log(line(r.project, r.score));
  console.log(line('ALL', total));
  if (SAVE) {
    fs.mkdirSync(out, { recursive: true });
    const mean = { n: total.n, at5: total.at5 / total.n, at10: total.at10 / total.n, at20: total.at20 / total.n, first: total.first / total.n, pack: total.pack / total.n };
    fs.writeFileSync(path.join(out, `${SAVE.replace(/[^\w.-]/g, '_')}.json`), `${JSON.stringify(mean, null, 2)}\n`);
  }
  return 0;
}

main().catch((err) => { console.error(err); return 2; }).then((code) => process.exit(code));
