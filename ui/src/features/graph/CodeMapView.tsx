/**
 * One project's code at a glance: each box is a folder, as large as the files in it and as warm
 * as the recent work there. Picking one shows what it leans on and what leans on it.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { ArrowLeft, Flame } from 'lucide-react';
import { Button, EmptyState } from '../../ui';
import { treemap } from './graphLayout';
import { count, type CodeMap, type Selection } from './types';

/** "app/src/main/java/com/acme/cart" → "cart", with the rest above it when there is room. */
const nameOf = (id: string) => id.split('/').pop()!;
const HEIGHT = 560;

export default function CodeMapView({ map, name, selected, onSelect, onBack, hits }: {
  map: CodeMap; name: string; selected: Selection; onSelect: (s: Selection) => void; onBack: () => void; hits: string[] | null;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // A tiny folder still gets a box that can be pressed.
  const boxes = useMemo(() => treemap(map.areas, (a) => Math.max(a.files, map.files / 90), width, HEIGHT), [map, width]);
  const hottest = Math.max(1, ...map.areas.map((a) => a.heat));
  const [hover, setHover] = useState<string | null>(null);
  const focus = hover ?? (selected?.kind === 'area' ? selected.id : null);
  const uses = new Map(map.links.filter((l) => l.from === focus).map((l) => [l.to, l.imports]));
  const usedBy = new Map(map.links.filter((l) => l.to === focus).map((l) => [l.from, l.imports]));
  const hitsIn = (id: string) => (hits ?? []).filter((f) => f.startsWith(`${id}/`)).length;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 px-3 pb-3 pt-3 sm:px-4">
        <Button size="sm" variant="secondary" onClick={onBack} icon={<ArrowLeft aria-hidden className="h-3.5 w-3.5" />}>All projects</Button>
        <p className="min-w-0 flex-1 text-sm"><span className="font-semibold">{name}</span> <span className="text-muted">· {count(map.files, 'file')} in {count(map.areas.length, 'folder')}</span></p>
        <p className="flex items-center gap-1.5 text-xs text-muted"><Flame aria-hidden className="h-3.5 w-3.5 text-agent-coder" />Warmer: more recent work</p>
      </div>
      {map.areas.length === 0 ? <EmptyState icon={<Flame className="h-5 w-5" />} title="Its code is not read yet" text="FryDay is still indexing this project. Come back in a minute." /> : (
        <div ref={box} role="group" aria-label={`Folders of ${name}`} className="relative mx-3 mb-3 overflow-hidden rounded-xl sm:mx-4 sm:mb-4" style={{ height: HEIGHT }}>
          {boxes.map(({ item: a, x, y, w, h }) => {
            const picked = selected?.kind === 'area' && selected.id === a.id;
            const found = hitsIn(a.id);
            const role = !focus || focus === a.id ? null : uses.has(a.id) && usedBy.has(a.id) ? 'both' : uses.has(a.id) ? 'uses' : usedBy.has(a.id) ? 'usedBy' : 'none';
            const dim = role === 'none' || (!focus && hits !== null && found === 0);
            return (
              <button key={a.id} type="button" aria-pressed={picked} onClick={() => onSelect(picked ? null : { kind: 'area', id: a.id })}
                onPointerEnter={() => setHover(a.id)} onPointerLeave={() => setHover(null)} title={a.id}
                aria-label={`${a.id}, ${count(a.files, 'file')}${found ? `, ${`${found} ${found === 1 ? 'match' : 'matches'}`}` : ''}`}
                className={clsx('absolute flex flex-col items-start justify-start overflow-hidden rounded-lg border text-left transition-[opacity,border-color] duration-200 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                  picked || focus === a.id || found ? 'border-accent' : role === 'uses' || role === 'both' ? 'border-info' : role === 'usedBy' ? 'border-ok' : 'border-line', dim ? 'opacity-30' : 'opacity-100')}
                style={{ left: x + 2, top: y + 2, width: Math.max(0, w - 4), height: Math.max(0, h - 4), backgroundColor: `rgb(var(--agent-coder) / ${(0.05 + 0.4 * Math.sqrt(a.heat / hottest)).toFixed(3)})` }}>
                {w > 44 && h > 26 && (
                  <span className={clsx('block max-w-full leading-tight', w > 90 ? 'p-2' : 'p-1.5')}>
                    <span className="block truncate text-xs font-semibold text-fg">{nameOf(a.id)}</span>
                    {h > 50 && w > 62 && <span className="mt-0.5 block truncate text-micro text-muted">{role === 'uses' || role === 'both' ? `imported ${uses.get(a.id)}×` : role === 'usedBy' ? `imports it ${usedBy.get(a.id)}×` : count(a.files, 'file')}</span>}
                    {h > 72 && w > 110 && found > 0 && <span className="mt-1 inline-block rounded-full bg-accent px-1.5 text-micro font-semibold text-on-accent">{`${found} ${found === 1 ? 'match' : 'matches'}`}</span>}
                    {h > 96 && w > 130 && !found && a.contracts > 0 && <span className="mt-1 block text-micro text-muted">{count(a.contracts, 'route')} used by others</span>}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
