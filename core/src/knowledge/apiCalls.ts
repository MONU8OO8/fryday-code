/**
 * Which project's routes another project's code calls, read from the code itself: a web app that
 * holds "/api/v1/loans/${id}/offers" calls whoever exposes GET /api/v1/loans/:id/offers. Unlike a
 * guess from an env key's name, this is evidence, and it names the exact contract between the two.
 *
 * Any string that looks like an API path counts, wherever it stands: many apps keep their paths
 * in one file of constants, far from the call.
 */

import type { Route } from './scan.js';

/** A path with its changing parts as `*`, and the files it stands in. */
export interface ApiPath { path: string; files: string[] }

const LITERAL = /(["'`])((?:https?:\/\/[^\s"'`/]+|\$\{[^}"'`]*\})?\/?[\w$][^\s"'`<>\\]{4,180})\1/g;
/** Words every API path has; matching on them alone says nothing. */
const COMMON = /^(api|apis|rest|v\d+(\.\d+)?|internal|public|private|\*)$/i;
const NOT_A_PATH = /^(\.|@|~)|\.(tsx?|jsx?|mjs|cjs|css|scss|json|png|jpe?g|svg|gif|webp|html?|pdf|mp[34]|woff2?|ttf|xml|ya?ml|md|kt|java|py)$|^(src|app|node_modules|application|image|text|video|audio|font|multipart)\//i;

/** One form for a route's path and a caller's: no host, no query, `*` for every changing part. */
export function normalisePath(raw: string, caller = false): string | null {
  let p = raw.replace(/^https?:\/\/[^/]+/i, '').replace(/^\$\{[^}]*\}/, '');
  p = p.replace(/\$\{[^}]*\}/g, '*').split(/[?#]/)[0]!;
  const open = caller && /[^/]\/$/.test(p); // "/users/" + id
  const parts = p.split('/').filter(Boolean).map((s) => (/^[:{[<%]|\*/.test(s) ? '*' : s));
  if (parts.length === 0 || parts.some((s) => !/^(\*|[\w.~-]+)$/.test(s))) return null;
  if (open) parts.push('*');
  return `/${parts.join('/')}`;
}

/** "/api/…" or "/v1/…": written as an API address, where "/checkout/session" may be a page or another company's API. */
const looksLikeApi = (path: string) => path.split('/').some((s) => /^(api|v\d+)$/i.test(s));
/** A web app's own server routes, there for its own pages: others do not call them unless they say so. */
const ownProxy = (r: Route) => /(^|\/)pages\/api\/|(^|\/)app\/.*\/?route\.[jt]s$/.test(r.file);

const telling = (path: string) => path.split('/').filter((s) => s && !COMMON.test(s));

/** The API paths a file's strings hold. */
export function apiPathsIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(LITERAL)) {
    const raw = m[2]!;
    if (!raw.includes('/') || NOT_A_PATH.test(raw)) continue;
    const path = normalisePath(raw, true);
    // At least two parts, one of them telling: "/api/v1" or "/login" could be anyone's.
    if (path && path.split('/').length > 2 && telling(path).length > 0) out.add(path);
    if (path && raw.endsWith('/') && path.split('/').length > 3 && telling(path).length > 0) out.add(path.slice(0, -2)); // or just a trailing slash
  }
  return [...out];
}

export interface Exposed { projectId: string; route: Route }
export interface ApiMatch { projectId: string; route: Route; confidence: number; files: string[] }

/** Every project's routes, found by how many parts they have. */
export class RouteIndex {
  private byLength = new Map<number, Array<Exposed & { parts: string[] }>>();

  constructor(projects: Array<{ id: string; routes: Route[] }>) {
    for (const p of projects) for (const route of p.routes) {
      const path = normalisePath(route.path);
      if (!path || telling(path).length === 0) continue;
      const parts = path.split('/').slice(1);
      this.byLength.set(parts.length, [...(this.byLength.get(parts.length) ?? []), { projectId: p.id, route, parts }]);
    }
  }

  /** Routes a path reaches, the most literal match first: /users/me before /users/:id. */
  find(path: string): Exposed[] {
    const parts = path.split('/').slice(1);
    let best = 0;
    let hits: Exposed[] = [];
    for (const r of this.byLength.get(parts.length) ?? []) {
      let same = 0;
      let word = 0;
      const ok = r.parts.every((s, i) => {
        if (s === '*') return true;
        if (s.toLowerCase() !== parts[i]!.toLowerCase()) return false;
        same++;
        if (!COMMON.test(s)) word++;
        return true;
      });
      if (!ok || word === 0 || same < best) continue;
      if (same > best) { best = same; hits = []; }
      hits.push({ projectId: r.projectId, route: r.route });
    }
    return hits;
  }
}

/**
 * What `caller` calls. `linked` is the projects its env keys already point at: when two projects
 * expose the same path (a gateway and the service behind it), the one it has an address for is meant.
 * Still two: no link, because half of such guesses would be wrong.
 */
export function matchApiCalls(caller: { id: string; routes: Route[]; apiPaths: ApiPath[] }, index: RouteIndex, linked: Set<string>): ApiMatch[] {
  const own = new Set(caller.routes.map((r) => normalisePath(r.path)));
  const out = new Map<string, ApiMatch>();
  for (const p of caller.apiPaths) {
    let hits = index.find(p.path).filter((h) => h.projectId !== caller.id);
    // Its own route written down again, unless it passes the same path on to a project it has an address for.
    if (own.has(p.path)) hits = hits.filter((h) => linked.has(h.projectId));
    const projects = new Set(hits.map((h) => h.projectId));
    if (projects.size > 1) {
      hits = hits.filter((h) => linked.has(h.projectId));
      if (new Set(hits.map((h) => h.projectId)).size !== 1) continue;
    }
    // Seen in code: an address for that project, or an API path with two telling words. Less is a guess.
    for (const h of hits) {
      const known = linked.has(h.projectId);
      if (!known && (ownProxy(h.route) || !looksLikeApi(p.path))) continue;
      const sure = known || telling(p.path).length >= 2;
      const key = `${h.projectId} ${h.route.method} ${h.route.path}`;
      const had = out.get(key);
      if (had) { had.files = [...new Set([...had.files, ...p.files])].slice(0, 5); had.confidence = Math.max(had.confidence, sure ? 1 : 0.6); }
      else out.set(key, { projectId: h.projectId, route: h.route, confidence: sure ? 1 : 0.6, files: p.files.slice(0, 5) });
    }
  }
  return [...out.values()];
}
