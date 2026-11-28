// Grep and Glob for FryDay's own agent loop. Core runs this file inside the OS sandbox with the
// workspace read-only (tools/search.ts), so a search can read nothing else, write nothing, and
// a regular expression that never finishes is stopped by the sandbox's timeout.
//
// It walks with lstat and never follows a symbolic link, skips .git/ and node_modules/, and
// never reads or lists a secrets file (the guard's own rule). Its answer is one JSON line.
//
//   node searchHelper.mjs <base64 JSON request>
//   { mode: 'glob', root, pattern }                                   → files, newest first
//   { mode: 'grep', root, pattern, ignoreCase, glob, output, limit }  → lines, files or counts

import fs from 'node:fs';
import path from 'node:path';
import { isSecretFile } from '../../../guard/decide.mjs';

const MAX_RESULTS = 1000;
const MAX_VISITED = 200_000;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_LINE_CHARS = 300;
const SKIP_DIRS = new Set(['.git', 'node_modules']);

/** A glob (**, *, ?, {a,b}, [abc]) as a regular expression over a path relative to the root. */
export function globToRegex(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        const slash = glob[i + 2] === '/';
        re += slash ? '(?:.*/)?' : '.*';
        i += slash ? 2 : 1;
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{') {
      const end = glob.indexOf('}', i);
      if (end < 0) { re += '\\{'; continue; }
      re += `(?:${glob.slice(i + 1, end).split(',').map((p) => globToRegex(p).slice(1, -1)).join('|')})`;
      i = end;
    } else if (c === '[') {
      const end = glob.indexOf(']', i);
      if (end < 0) { re += '\\['; continue; }
      re += `[${glob.slice(i + 1, end).replace(/\\/g, '\\\\')}]`;
      i = end;
    } else re += c.replace(/[.+^$()|\\]/g, '\\$&');
  }
  return `^${re}$`;
}

/** Every regular file under root, as paths relative to it; links are not followed. A file root is itself. */
function walk(root) {
  const out = [];
  let top;
  try { top = fs.lstatSync(root); } catch { return { files: out, truncated: false }; }
  if (top.isSymbolicLink()) return { files: out, truncated: false };
  if (top.isFile()) {
    if (!isSecretFile(root)) out.push({ rel: '', mtime: top.mtimeMs, size: top.size });
    return { files: out, truncated: false };
  }
  let visited = 0;
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    let entries;
    try { entries = fs.readdirSync(path.join(root, rel)); } catch { continue; }
    for (const name of entries) {
      if (++visited > MAX_VISITED) return { files: out, truncated: true };
      const relPath = rel ? `${rel}/${name}` : name;
      let st;
      try { st = fs.lstatSync(path.join(root, relPath)); } catch { continue; }
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) { if (!SKIP_DIRS.has(name)) stack.push(relPath); continue; }
      if (st.isFile() && !isSecretFile(path.join(root, relPath))) out.push({ rel: relPath, mtime: st.mtimeMs, size: st.size });
    }
  }
  return { files: out, truncated: false };
}

function globMode(req) {
  const re = new RegExp(globToRegex(req.pattern));
  const { files, truncated } = walk(req.root);
  const hits = files.filter((f) => re.test(f.rel)).sort((a, b) => b.mtime - a.mtime);
  return { lines: hits.slice(0, MAX_RESULTS).map((f) => f.rel), truncated: truncated || hits.length > MAX_RESULTS, total: hits.length };
}

function grepMode(req) {
  const re = new RegExp(req.pattern, req.ignoreCase ? 'i' : '');
  const only = req.glob ? new RegExp(globToRegex(req.glob.includes('/') ? req.glob : `**/${req.glob}`)) : null;
  const limit = Math.min(MAX_RESULTS, Math.max(1, req.limit ?? MAX_RESULTS));
  const { files, truncated } = walk(req.root);
  const lines = [];
  let more = truncated;
  for (const f of files.sort((a, b) => a.rel.localeCompare(b.rel))) {
    if (only && !only.test(f.rel)) continue;
    if (f.size > MAX_FILE_BYTES) continue;
    let text;
    try { text = fs.readFileSync(path.join(req.root, f.rel)); } catch { continue; }
    if (text.includes(0)) continue;
    const rows = text.toString('utf8').split('\n');
    let count = 0;
    for (let i = 0; i < rows.length; i++) {
      if (!re.test(rows[i])) continue;
      count++;
      if (req.output === 'content') {
        if (lines.length >= limit) { more = true; break; }
        const row = rows[i].length > MAX_LINE_CHARS ? `${rows[i].slice(0, MAX_LINE_CHARS)}…` : rows[i];
        lines.push(`${f.rel || path.basename(req.root)}:${i + 1}:${row}`);
      } else if (req.output !== 'count') break;
    }
    if (count && req.output === 'count') lines.push(`${f.rel || path.basename(req.root)}:${count}`);
    if (count && req.output !== 'content' && req.output !== 'count') lines.push(f.rel || path.basename(req.root));
    if (lines.length >= limit) { more = true; break; }
  }
  return { lines, truncated: more };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname;
if (isMain) {
  try {
    const req = JSON.parse(Buffer.from(process.argv[2] ?? '', 'base64').toString('utf8'));
    const answer = req.mode === 'glob' ? globMode(req) : grepMode(req);
    process.stdout.write(`${JSON.stringify({ ok: true, ...answer })}\n`);
  } catch (err) {
    process.stdout.write(`${JSON.stringify({ ok: false, error: String(err && err.message || err).slice(0, 300) })}\n`);
  }
}
