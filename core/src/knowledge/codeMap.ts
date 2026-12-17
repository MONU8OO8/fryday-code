/**
 * One project's code as a map: its folders, how much of it lives where, which folder leans on
 * which (imports), and where work has been happening (past commits). Built from the code index,
 * so it costs no reading of the repository.
 */

import { indexDb } from './index/store.js';
import { contractsOf } from './graph.js';

export interface CodeArea {
  id: string;
  files: number;
  /** Changes in past commits, the last ones counting most (halved every 90 days). */
  heat: number;
  /** Routes in it that other projects call. */
  contracts: number;
  /** The files most leaned on and most changed. */
  top: Array<{ path: string; usedBy: number; changes: number }>;
}
export interface CodeMap { projectId: string; areas: CodeArea[]; links: Array<{ from: string; to: string; imports: number }>; files: number }

const MAX_AREAS = 30;
const HALF_LIFE_S = 90 * 24 * 3600;

/**
 * Folders to draw: start from the top ones and keep opening the largest until there are enough.
 * A folder holding a single folder is opened for free: "app/src/main/java/com/acme" says nothing.
 */
export function areasOf(paths: string[], max = MAX_AREAS): Map<string, string> {
  type Group = { id: string; files: string[]; open: boolean };
  const split = (g: Group): Group[] => {
    const depth = g.id === '' ? 0 : g.id.split('/').length;
    const parts = new Map<string, string[]>();
    const loose: string[] = [];
    for (const f of g.files) {
      const segs = f.split('/');
      if (segs.length - 1 <= depth) { loose.push(f); continue; }
      const id = segs.slice(0, depth + 1).join('/');
      parts.set(id, [...(parts.get(id) ?? []), f]);
    }
    const out: Group[] = [...parts].map(([id, files]) => ({ id, files, open: true }));
    if (loose.length) out.push({ id: g.id || '(top level)', files: loose, open: false });
    return out;
  };
  let groups = split({ id: '', files: paths, open: true });
  for (;;) {
    const next = groups.filter((g) => g.open && g.files.length > 1).sort((a, b) => b.files.length - a.files.length)[0];
    if (!next) break;
    let opened = split(next);
    if (opened.length > 1 && next.files.length <= Math.max(8, paths.length / 40)) { next.open = false; continue; }
    // Too many folders to draw them all: the largest, and one box for the rest of it.
    const room = max - groups.length + 1;
    if (opened.length > 1 && opened.length > room) {
      if (room < 3 || next.files.length < paths.length / 8) { next.open = false; continue; }
      const bySize = opened.filter((g) => g.open).sort((a, b) => b.files.length - a.files.length);
      const kept = bySize.slice(0, room - 1);
      const rest = opened.filter((g) => !kept.includes(g)).flatMap((g) => g.files);
      opened = [...kept, { id: next.id, files: rest, open: false }];
    }
    groups = [...groups.filter((g) => g !== next), ...opened];
  }
  const of = new Map<string, string>();
  for (const g of groups) for (const f of g.files) of.set(f, g.id);
  return of;
}

export function codeMap(projectId: string, now = Date.now() / 1000): CodeMap {
  const db = indexDb();
  const paths = (db.prepare('SELECT path FROM files WHERE project_id = ? ORDER BY path').all(projectId) as Array<{ path: string }>).map((r) => r.path);
  const areaOf = areasOf(paths);
  const areas = new Map<string, CodeArea>();
  for (const id of areaOf.values()) { const a = areas.get(id); if (a) a.files++; else areas.set(id, { id, files: 1, heat: 0, contracts: 0, top: [] }); }

  const usedBy = new Map<string, number>();
  const links = new Map<string, { from: string; to: string; imports: number }>();
  for (const e of db.prepare('SELECT from_path, to_path FROM imports WHERE project_id = ?').all(projectId) as Array<{ from_path: string; to_path: string }>) {
    usedBy.set(e.to_path, (usedBy.get(e.to_path) ?? 0) + 1);
    const from = areaOf.get(e.from_path);
    const to = areaOf.get(e.to_path);
    if (!from || !to || from === to) continue;
    const l = links.get(`${from}\0${to}`);
    if (l) l.imports++; else links.set(`${from}\0${to}`, { from, to, imports: 1 });
  }
  const changes = new Map<string, number>();
  for (const c of db.prepare('SELECT cf.path, c.at FROM commit_files cf JOIN commits c ON c.id = cf.commit_id WHERE c.project_id = ?').all(projectId) as Array<{ path: string; at: number }>) {
    const area = areas.get(areaOf.get(c.path) ?? '');
    if (!area) continue;
    changes.set(c.path, (changes.get(c.path) ?? 0) + 1);
    area.heat += 0.5 ** (Math.max(0, now - c.at) / HALF_LIFE_S);
  }
  for (const c of contractsOf(projectId)) { const a = c.file ? areas.get(areaOf.get(c.file) ?? '') : undefined; if (a) a.contracts++; }
  const weight = (p: string) => (usedBy.get(p) ?? 0) + (changes.get(p) ?? 0);
  for (const p of [...paths].sort((a, b) => weight(b) - weight(a))) {
    const a = areas.get(areaOf.get(p)!)!;
    if (a.top.length < 6 && weight(p) > 0) a.top.push({ path: p, usedBy: usedBy.get(p) ?? 0, changes: changes.get(p) ?? 0 });
  }
  return {
    projectId, files: paths.length,
    areas: [...areas.values()].map((a) => ({ ...a, heat: Math.round(a.heat * 10) / 10 })).sort((a, b) => b.files - a.files),
    links: [...links.values()].sort((a, b) => b.imports - a.imports),
  };
}

export interface IndexHealth { files: number; pieces: number; withMeaning: number; commits: number; error: string | null }

/** How much of each project search can see, for the owner. */
export function indexHealth(): Map<string, IndexHealth> {
  const db = indexDb();
  const out = new Map<string, IndexHealth>();
  for (const s of db.prepare('SELECT project_id, files, chunks, error FROM index_state').all() as Array<{ project_id: string; files: number; chunks: number; error: string | null }>) {
    out.set(s.project_id, { files: s.files, pieces: s.chunks, withMeaning: 0, commits: 0, error: s.error });
  }
  for (const r of db.prepare('SELECT f.project_id AS id, AVG(b.embedded) AS part FROM files f JOIN blobs b ON b.blob_sha = f.blob_sha GROUP BY f.project_id').all() as Array<{ id: string; part: number }>) {
    const h = out.get(r.id); if (h) h.withMeaning = Math.floor(r.part * 100) / 100;
  }
  for (const r of db.prepare('SELECT project_id AS id, COUNT(*) AS n FROM commits GROUP BY project_id').all() as Array<{ id: string; n: number }>) {
    const h = out.get(r.id); if (h) h.commits = r.n;
  }
  return out;
}
