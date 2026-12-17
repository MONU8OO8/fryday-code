/**
 * Where each node of the service graph goes: columns read left to right, from the apps people
 * open, through what they call, to outside services. Services often call each other in circles,
 * so each pair is first given one direction (the way more routes go). Within a column, nodes are
 * ordered so few lines cross. Projects linked to nothing wait in a row underneath.
 */

export interface LayoutNode { id: string; kind: string; label: string }
export interface LayoutLink { from: string; to: string; via?: unknown[] }

export const NODE_W = 200;
export const NODE_H = 58;
const GAP_X = 92;
const GAP_Y = 40;
const PAD = 28;
const SWEEPS = 8;
const MAX_COLUMNS = 4;
const PER_LOOSE_ROW = 5;

const weightOf = (l: LayoutLink) => Math.max(1, l.via?.length ?? 1);

/** The links that decide the columns: strongest first, leaving out any that would close a circle. */
function forward<L extends LayoutLink>(links: L[]): L[] {
  const next = new Map<string, Set<string>>();
  const reaches = (from: string, to: string, seen = new Set<string>()): boolean => {
    if (from === to) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    for (const n of next.get(from) ?? []) if (reaches(n, to, seen)) return true;
    return false;
  };
  return [...links].sort((a, b) => weightOf(b) - weightOf(a) || a.from.localeCompare(b.from) || a.to.localeCompare(b.to)).filter((l) => {
    if (reaches(l.to, l.from)) return false;
    next.set(l.from, (next.get(l.from) ?? new Set()).add(l.to));
    return true;
  });
}

function crossings(cols: LayoutNode[][], links: LayoutLink[]): number {
  const at = new Map<string, { c: number; i: number }>();
  cols.forEach((col, c) => col.forEach((n, i) => at.set(n.id, { c, i })));
  let total = 0;
  const ends = links.flatMap((l) => {
    const a = at.get(l.from); const b = at.get(l.to);
    return a && b && a.c !== b.c ? [a.c < b.c ? [a, b] as const : [b, a] as const] : [];
  });
  for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
    const [a, b] = ends[i]!; const [c, d] = ends[j]!;
    if (a.c === c.c && b.c === d.c && (a.i - c.i) * (b.i - d.i) < 0) total++;
  }
  return total;
}

function sweep<N extends LayoutNode>(cols: N[][], links: LayoutLink[], right: boolean): N[][] {
  const next = cols.map((c) => [...c]);
  const place = () => new Map(next.flatMap((c) => c.map((n, i) => [n.id, c.length > 1 ? i / (c.length - 1) : 0.5] as const)));
  for (const c of right ? next.keys() : [...next.keys()].reverse()) {
    const at = place();
    const centre = (id: string) => {
      let sum = 0; let n = 0;
      for (const l of links) { const o = l.from === id ? l.to : l.to === id ? l.from : null; const p = o ? at.get(o) : undefined; if (p !== undefined) { sum += p * weightOf(l); n += weightOf(l); } }
      return n ? sum / n : at.get(id)!;
    };
    const key = new Map(next[c]!.map((n) => [n.id, centre(n.id)]));
    next[c]!.sort((a, b) => key.get(a.id)! - key.get(b.id)! || a.label.localeCompare(b.label));
  }
  return next;
}

export function layout<N extends LayoutNode, L extends LayoutLink>(nodes: N[], links: L[]) {
  const ids = new Set(nodes.map((n) => n.id));
  const live = links.filter((l) => ids.has(l.from) && ids.has(l.to) && l.from !== l.to);
  const linked = new Set(live.flatMap((l) => [l.from, l.to]));
  const projects = live.filter((l) => nodes.find((n) => n.id === l.to)!.kind === 'project');
  const steps = forward(projects);
  const column = new Map<string, number>(nodes.map((n) => [n.id, 0]));
  for (let moved = true, i = 0; moved && i <= nodes.length; i++) {
    moved = false;
    for (const l of steps) { const want = column.get(l.from)! + 1; if (want > column.get(l.to)!) { column.set(l.to, want); moved = true; } }
  }
  // A long chain is squeezed: more columns than this and the map no longer fits a screen.
  const deepest = Math.max(0, ...column.values());
  const squeeze = (c: number) => (deepest < MAX_COLUMNS ? c : Math.round((c / deepest) * (MAX_COLUMNS - 1)));
  const cols: N[][] = [];
  const outside = Math.min(deepest, MAX_COLUMNS - 1) + 1;
  for (const n of nodes) if (linked.has(n.id)) (cols[n.kind === 'project' ? squeeze(column.get(n.id)!) : outside] ??= []).push(n);
  let best = cols.filter(Boolean).map((c) => c.sort((a, b) => a.label.localeCompare(b.label)));
  let fewest = crossings(best, live);
  let cur = best;
  for (let i = 0; i < SWEEPS && fewest > 0; i++) {
    cur = sweep(cur, live, i % 2 === 0);
    const c = crossings(cur, live);
    if (c < fewest) { best = cur; fewest = c; }
  }
  const tallest = Math.max(1, ...best.map((c) => c.length));
  const height = tallest * NODE_H + (tallest - 1) * GAP_Y;
  const pos = new Map<string, { x: number; y: number }>();
  best.forEach((col, c) => {
    // A short column is spread over the height, so lines spread too.
    const gap = col.length > 1 ? Math.min((height - col.length * NODE_H) / (col.length - 1), NODE_H * 1.6) : 0;
    const top = PAD + (height - (col.length * NODE_H + (col.length - 1) * gap)) / 2;
    col.forEach((n, i) => pos.set(n.id, { x: PAD + c * (NODE_W + GAP_X), y: top + i * (NODE_H + gap) }));
  });
  const loose = nodes.filter((n) => !linked.has(n.id)).sort((a, b) => a.label.localeCompare(b.label));
  const looseTop = PAD + (best.length ? height + 54 : 0);
  loose.forEach((n, i) => pos.set(n.id, { x: PAD + (i % PER_LOOSE_ROW) * (NODE_W + 24), y: looseTop + Math.floor(i / PER_LOOSE_ROW) * (NODE_H + GAP_Y) }));
  const looseRows = Math.ceil(loose.length / PER_LOOSE_ROW);
  const wide = best.length * NODE_W + Math.max(0, best.length - 1) * GAP_X;
  const looseWide = Math.min(loose.length, PER_LOOSE_ROW) * (NODE_W + 24);
  return {
    pos, links: live, crossings: fewest,
    looseTop: loose.length ? looseTop : null,
    width: Math.max(640, PAD * 2 + Math.max(wide, looseWide)),
    height: PAD * 2 + (best.length ? height : 0) + (looseRows ? (best.length ? 54 : 0) + looseRows * (NODE_H + GAP_Y) : 0),
  };
}

/** The line of a link: side to side between columns, around the outside within one. */
export function linkPath(a: { x: number; y: number }, b: { x: number; y: number }): string {
  const ay = a.y + NODE_H / 2;
  const by = b.y + NODE_H / 2;
  if (Math.abs(a.x - b.x) < 1) {
    const x = a.x + NODE_W;
    const out = 34 + Math.min(40, Math.abs(ay - by) / 8);
    return `M${x},${ay} C${x + out},${ay} ${x + out},${by} ${x + 2},${by}`;
  }
  const right = b.x > a.x;
  const x1 = right ? a.x + NODE_W : a.x;
  const x2 = right ? b.x - 2 : b.x + NODE_W + 2;
  const bend = Math.max(50, Math.abs(x2 - x1) / 2) * (right ? 1 : -1);
  return `M${x1},${ay} C${x1 + bend},${ay} ${x2 - bend},${by} ${x2},${by}`;
}

export interface Box<T> { item: T; x: number; y: number; w: number; h: number }

/** A squarified treemap: boxes as large as their value, kept close to square so their names fit. */
export function treemap<T>(items: T[], valueOf: (t: T) => number, w: number, h: number): Array<Box<T>> {
  const total = items.reduce((n, t) => n + valueOf(t), 0);
  if (total <= 0 || w <= 0 || h <= 0) return [];
  const rest = items.map((item) => ({ item, area: (valueOf(item) / total) * w * h })).sort((a, b) => b.area - a.area);
  const out: Array<Box<T>> = [];
  let [x, y, rw, rh] = [0, 0, w, h];
  const worst = (row: typeof rest, side: number) => {
    const sum = row.reduce((n, r) => n + r.area, 0);
    return Math.max(...row.map((r) => Math.max((side * side * r.area) / (sum * sum), (sum * sum) / (side * side * r.area))));
  };
  while (rest.length) {
    const side = Math.min(rw, rh);
    const row = [rest.shift()!];
    while (rest.length && worst([...row, rest[0]!], side) <= worst(row, side)) row.push(rest.shift()!);
    const thick = row.reduce((n, r) => n + r.area, 0) / side;
    let along = 0;
    for (const r of row) {
      const len = r.area / thick;
      out.push(rw >= rh ? { item: r.item, x, y: y + along, w: thick, h: len } : { item: r.item, x: x + along, y, w: len, h: thick });
      along += len;
    }
    if (rw >= rh) { x += thick; rw -= thick; } else { y += thick; rh -= thick; }
  }
  return out;
}
