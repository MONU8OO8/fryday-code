/**
 * The map of projects: apps on the left, what they call to the right. A line is as thick as the
 * number of routes behind it. Lines are quiet until a project is pointed at or picked; then its
 * own lines light up and flow from caller to callee. Found code marks the projects it is in.
 */

import { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import clsx from 'clsx';
import { Maximize2, Minus, Plus } from 'lucide-react';
import { usePanZoom } from '../../hooks/usePanZoom';
import { layout, linkPath, NODE_H, NODE_W } from './graphLayout';
import { CERTAINTY, certaintyOf, count, onActivate, short, type Certainty, type Graph, type Selection, type ServiceLink } from './types';

const thickness = (l: ServiceLink) => 1.25 + Math.min(5, Math.log2(l.via.length + 1) * 0.75);
const TONE: Record<Certainty, string> = { confirmed: 'text-ok', seen: 'text-accent', guess: 'text-warn' };

export default function ServiceMap({ graph, links, showOutside, selected, onSelect, labelOf, busy, hits }: {
  graph: Graph; links: ServiceLink[]; showOutside: boolean; selected: Selection; onSelect: (s: Selection) => void;
  labelOf: (id: string) => string; busy: Set<string>; hits: Map<string, number> | null;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const still = useReducedMotion();
  const nodes = useMemo(() => graph.services.filter((n) => showOutside || n.kind === 'project'), [graph, showOutside]);
  const drawn = useMemo(() => layout(nodes, links), [nodes, links]);
  const size = useMemo(() => ({ w: drawn.width, h: drawn.height }), [drawn]);
  const pz = usePanZoom(size);
  const about = useMemo(() => new Map(graph.projects.map((p) => [p.id, p])), [graph]);

  const focus = hover ?? (selected?.kind === 'node' ? selected.id : null);
  const near = useMemo(() => (focus ? new Set([focus, ...drawn.links.flatMap((l) => (l.from === focus ? [l.to] : l.to === focus ? [l.from] : []))]) : null), [focus, drawn]);

  return (
    <div className="relative">
      <div className="absolute right-3 top-3 z-10 flex flex-col gap-1 rounded-xl border border-line bg-surface/90 p-1 shadow-card backdrop-blur">
        {([['Zoom in', pz.zoomIn, Plus], ['Zoom out', pz.zoomOut, Minus], ['Show it all', pz.fitAll, Maximize2]] as const).map(([label, act, Icon]) => (
          <button key={label} type="button" onClick={act} aria-label={label} title={label} className="rounded-lg p-1.5 text-muted hover:bg-line/40 hover:text-fg"><Icon className="h-4 w-4" /></button>
        ))}
      </div>
      <svg ref={pz.ref} role="group" aria-label="Projects and what they call" viewBox={`${pz.view.x} ${pz.view.y} ${pz.view.w} ${pz.view.h}`}
        preserveAspectRatio="xMidYMid meet" className="block h-[68vh] min-h-[400px] w-full cursor-grab touch-none select-none active:cursor-grabbing" {...pz.handlers}>
        <defs>
          <pattern id="graph-dots" width="26" height="26" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" className="fill-line" /></pattern>
          {(Object.keys(CERTAINTY) as Certainty[]).map((c) => (
            <marker key={c} id={CERTAINTY[c].marker} viewBox="0 0 10 10" refX="8" refY="5" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" orient="auto" className={TONE[c]}>
              <path d="M0,0.5 L9,5 L0,9.5 z" fill="currentColor" />
            </marker>
          ))}
        </defs>
        <rect data-bg="" x={pz.view.x - pz.view.w} y={pz.view.y - pz.view.h} width={pz.view.w * 3} height={pz.view.h * 3} fill="url(#graph-dots)" onClick={() => onSelect(null)} />
        {drawn.looseTop !== null && <text x={28} y={drawn.looseTop - 14} className="fill-muted text-xs">Not linked to anything yet</text>}

        {drawn.links.map((l) => {
          const c = certaintyOf(l);
          const d = linkPath(drawn.pos.get(l.from)!, drawn.pos.get(l.to)!);
          const picked = selected?.kind === 'link' && selected.from === l.from && selected.to === l.to;
          const lit = picked || l.from === focus || l.to === focus;
          const select = () => onSelect({ kind: 'link', from: l.from, to: l.to });
          return (
            <g key={`${l.from}→${l.to}`} role="button" tabIndex={0} onClick={select} onKeyDown={onActivate(select)} className="group cursor-pointer focus:outline-none"
              aria-label={`${labelOf(l.from)} calls ${labelOf(l.to)}, ${count(l.via.length, 'way')}, ${CERTAINTY[c].label}`}
              style={{ opacity: lit ? 1 : focus || hits ? 0.07 : 0.38, transition: 'opacity 180ms' }}>
              <path d={d} fill="none" stroke="transparent" strokeWidth="16" />
              <path d={d} fill="none" className={clsx(CERTAINTY[c].stroke, 'group-focus-visible:stroke-fg')} strokeWidth={thickness(l) + (picked ? 1.5 : 0)} strokeDasharray={c === 'guess' ? '6 5' : undefined} markerEnd={`url(#${CERTAINTY[c].marker})`} />
              {lit && !still && <path d={d} fill="none" className="graph-flow stroke-surface" strokeWidth={Math.max(2, thickness(l) - 1)} strokeLinecap="round" />}
              <title>{`${labelOf(l.from)} → ${labelOf(l.to)}: ${l.via.slice(0, 6).map((v) => v.label).join(', ')}${l.via.length > 6 ? ` and ${l.via.length - 6} more` : ''}`}</title>
            </g>
          );
        })}

        {nodes.map((n, i) => {
          const p = drawn.pos.get(n.id)!;
          const project = n.kind === 'project';
          const info = n.projectId ? about.get(n.projectId) : undefined;
          const picked = selected?.kind === 'node' && selected.id === n.id;
          const found = n.projectId ? hits?.get(n.projectId) : undefined;
          const dim = near ? !near.has(n.id) : hits ? !found : false;
          const select = () => onSelect({ kind: 'node', id: n.id });
          const line = !project ? 'Outside service' : info?.scan?.error || !info?.scan ? 'Not read yet'
            : [info.frameworks?.[0], info.routes ? count(info.routes, 'route') : info.index?.files ? count(info.index.files, 'file') : ''].filter(Boolean).join(' · ') || 'Read';
          return (
            <motion.g key={n.id} role="button" tabIndex={0} aria-pressed={picked} aria-label={`${project ? 'Project' : 'Outside service'} ${n.label}, ${line}${found ? `, ${count(found, 'matching file')}` : ''}`}
              onClick={select} onKeyDown={onActivate(select)} onPointerEnter={() => setHover(n.id)} onPointerLeave={() => setHover(null)} className="group cursor-pointer focus:outline-none"
              initial={still ? false : { x: p.x, y: p.y, opacity: 0 }} animate={{ x: p.x, y: p.y, opacity: dim ? 0.25 : 1 }}
              transition={still ? { duration: 0 } : { type: 'spring', stiffness: 260, damping: 30, delay: Math.min(i * 0.015, 0.3) }}>
              {busy.has(n.projectId ?? '') && <rect width={NODE_W} height={NODE_H} rx={12} className="graph-pulse fill-none stroke-accent" strokeWidth={2} />}
              <rect width={NODE_W} height={NODE_H} rx={12} strokeWidth={picked || found ? 2 : 1} strokeDasharray={project ? undefined : '4 3'}
                className={clsx(project ? 'fill-surface' : 'fill-canvas', picked || found ? 'stroke-accent' : 'stroke-line', 'transition-colors group-hover:stroke-accent group-focus-visible:stroke-accent')} />
              <text x={14} y={25} className="pointer-events-none fill-fg text-[13px] font-semibold">{short(n.label, 25)}</text>
              <text x={14} y={43} className="pointer-events-none fill-muted text-micro">{short(line, 32)}</text>
              {found && <g transform={`translate(${NODE_W - 10}, -2)`}><circle r={12} className="fill-accent" /><text textAnchor="middle" y={4} className="fill-on-accent text-micro font-semibold">{found}</text></g>}
              <title>{n.label}</title>
            </motion.g>
          );
        })}
      </svg>
    </div>
  );
}
