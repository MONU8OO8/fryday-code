/**
 * The code index: every project's production code cut into pieces (chunk.ts), searchable by
 * keyword (SQLite FTS5, BM25) and by meaning (sqlite-vec, one vector per piece), with what past
 * commits changed (history.ts) and which file imports which.
 *
 * It lives in its own file beside the main database (<FRYDAY_HOME>/index.db), so a large index
 * never slows the database the rest of core uses, and it can be thrown away and rebuilt.
 *
 * Pieces are stored per git blob: a file that did not change between commits, or appears in two
 * tasks, is cut and embedded once. Which blob each path holds is kept per project (the
 * production commit) and per task (files the task changed), and a search only sees those.
 */

import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import * as sqliteVec from 'sqlite-vec';
import { getConfig } from '../../config.js';
import { wordsOf } from './words.js';
import { importSpecs } from './chunk.js';

export const VECTOR_DIMS = 384;

let db: Database.Database | null = null;
let vectors = false;

export function indexPath(): string {
  return process.env['FRYDAY_INDEX_DB'] ?? path.join(getConfig().home, 'index.db');
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS blobs (
  blob_sha TEXT PRIMARY KEY,
  indexed_at INTEGER NOT NULL,
  embedded INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS chunks (
  id INTEGER PRIMARY KEY,
  blob_sha TEXT NOT NULL REFERENCES blobs(blob_sha) ON DELETE CASCADE,
  start_line INTEGER NOT NULL,
  end_line INTEGER NOT NULL,
  kind TEXT NOT NULL,
  symbol TEXT,
  text TEXT NOT NULL,
  tokens INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS chunks_blob ON chunks(blob_sha);
CREATE TABLE IF NOT EXISTS files (
  project_id TEXT NOT NULL,
  path TEXT NOT NULL,
  blob_sha TEXT NOT NULL,
  PRIMARY KEY (project_id, path)
);
CREATE INDEX IF NOT EXISTS files_blob ON files(blob_sha);
CREATE TABLE IF NOT EXISTS task_files (
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  path TEXT NOT NULL,
  blob_sha TEXT,
  PRIMARY KEY (task_id, path)
);
CREATE TABLE IF NOT EXISTS blob_imports (
  blob_sha TEXT NOT NULL REFERENCES blobs(blob_sha) ON DELETE CASCADE,
  spec TEXT NOT NULL,
  PRIMARY KEY (blob_sha, spec)
);
CREATE TABLE IF NOT EXISTS imports (
  project_id TEXT NOT NULL,
  from_path TEXT NOT NULL,
  to_path TEXT NOT NULL,
  PRIMARY KEY (project_id, from_path, to_path)
);
CREATE TABLE IF NOT EXISTS index_state (
  project_id TEXT PRIMARY KEY,
  sha TEXT,
  indexed_at INTEGER NOT NULL,
  files INTEGER NOT NULL DEFAULT 0,
  chunks INTEGER NOT NULL DEFAULT 0,
  error TEXT
);
CREATE TABLE IF NOT EXISTS commits (
  id INTEGER PRIMARY KEY,
  project_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  subject TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS commits_project ON commits(project_id);
CREATE TABLE IF NOT EXISTS commit_files (
  commit_id INTEGER NOT NULL REFERENCES commits(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  PRIMARY KEY (commit_id, path)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS history_state (
  project_id TEXT PRIMARY KEY,
  sha TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS memory (
  task_id TEXT PRIMARY KEY,
  project_id TEXT,
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  outcome TEXT,
  at INTEGER NOT NULL,
  embedded INTEGER NOT NULL DEFAULT 0
);
`;

/**
 * What the keyword tables hold is words, not the text itself (words.ts), so they store no copy of
 * it: `content = ''`. Porter stemming makes "discounts" and "discount" one word.
 */
const WORD_TABLES = `
CREATE VIRTUAL TABLE IF NOT EXISTS chunk_words USING fts5(symbol, path, body, content = '', contentless_delete = 1, tokenize = 'porter unicode61');
CREATE VIRTUAL TABLE IF NOT EXISTS commit_words USING fts5(subject, content = '', contentless_delete = 1, tokenize = 'porter unicode61');
`;
const INDEX_VERSION = 2;

/** An index from an earlier version keeps its pieces and vectors; only the words and the imports are written again. */
function migrate(d: Database.Database): void {
  d.exec(WORD_TABLES);
  if ((d.pragma('user_version', { simple: true }) as number) >= INDEX_VERSION) return;
  d.transaction(() => {
    d.exec('DROP TABLE IF EXISTS chunks_fts; DELETE FROM chunk_words;');
    const insert = d.prepare('INSERT INTO chunk_words (rowid, symbol, path, body) VALUES (?, ?, ?, ?)');
    const spec = d.prepare('INSERT OR IGNORE INTO blob_imports (blob_sha, spec) VALUES (?, ?)');
    const rows = d.prepare(`SELECT c.id, c.blob_sha, c.symbol, c.text, COALESCE((SELECT path FROM files f WHERE f.blob_sha = c.blob_sha LIMIT 1), '') AS path FROM chunks c WHERE c.id > ? ORDER BY c.id LIMIT 2000`);
    for (let last = 0; ;) {
      const part = rows.all(last) as Array<{ id: number; blob_sha: string; symbol: string | null; text: string; path: string }>;
      if (part.length === 0) break;
      for (const c of part) {
        insert.run(c.id, wordsOf(c.symbol ?? ''), wordsOf(c.path), wordsOf(c.text));
        for (const i of importSpecs(c.text)) spec.run(c.blob_sha, i);
      }
      last = part[part.length - 1]!.id;
    }
    d.pragma(`user_version = ${INDEX_VERSION}`);
  })();
}

/** The index database, opened on first use. Vectors work only when sqlite-vec loads. */
export function indexDb(): Database.Database {
  if (db) return db;
  const file = indexPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  migrate(db);
  try {
    // A native extension from the package FryDay installed, never from a repository.
    sqliteVec.load(db);
    db.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS chunk_vec USING vec0(embedding float[${VECTOR_DIMS}]);
             CREATE VIRTUAL TABLE IF NOT EXISTS memory_vec USING vec0(embedding float[${VECTOR_DIMS}]);`);
    vectors = true;
  } catch (err) {
    vectors = false;
    console.warn(`[fryday-core] code search by meaning is off: sqlite-vec did not load (${err instanceof Error ? err.message : String(err)})`);
  }
  return db;
}

/** Whether vector search is available in this install. */
export function hasVectors(): boolean {
  indexDb();
  return vectors;
}

/** For tests: close and forget the index, so the next use opens FRYDAY_INDEX_DB afresh. */
export function closeIndex(): void {
  db?.close();
  db = null;
  vectors = false;
}
