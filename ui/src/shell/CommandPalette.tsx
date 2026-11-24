/**
 * ⌘K (Ctrl+K): jump to any task, project or page, or start something, by typing. Arrow keys
 * move, Enter opens, Escape closes. Tasks come from the same cached overview the board uses.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { CornerDownLeft, FolderGit2, Moon, Plus, Search, Sun, type LucideIcon } from 'lucide-react';
import { useOverview, useProjects } from '../data/queries';
import { setTheme } from '../theme';
import { Kbd } from '../ui';
import { NAV, NEW_TASK, taskPath } from './nav';

interface Hit { id: string; group: string; label: string; hint?: string; icon?: LucideIcon; run: () => void }

const match = (text: string, q: string) => text.toLowerCase().includes(q);

export function usePaletteShortcut(open: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
}

export default function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const overview = useOverview();
  const projects = useProjects();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) { el.showModal(); setQ(''); setAt(0); window.setTimeout(() => input.current?.focus(), 0); }
    if (!open && el.open) el.close();
  }, [open]);

  const go = (to: string) => () => { onClose(); navigate(to); };
  const hits = useMemo<Hit[]>(() => {
    const s = q.trim().toLowerCase();
    const actions: Hit[] = [
      { id: 'new', group: 'Do', label: 'New task', hint: 'describe a change for the team', icon: Plus, run: go(NEW_TASK) },
      { id: 'light', group: 'Do', label: 'Light theme', icon: Sun, run: () => { setTheme('light'); onClose(); } },
      { id: 'dark', group: 'Do', label: 'Dark theme', icon: Moon, run: () => { setTheme('dark'); onClose(); } },
    ];
    const pages: Hit[] = NAV.map((n) => ({ id: `p:${n.to}`, group: 'Go to', label: n.label, hint: n.hint, icon: n.icon, run: go(n.to) }));
    const tasks: Hit[] = (overview.data?.tasks ?? []).map((t) => ({ id: `t:${t.id}`, group: 'Tasks', label: t.title, hint: `${t.id} · ${t.line}`, run: go(taskPath(t.id)) }));
    const repos: Hit[] = (projects.data ?? []).map((p) => ({ id: `r:${p.id}`, group: 'Projects', label: p.name, hint: 'open its project settings', icon: FolderGit2, run: go('/settings/projects') }));
    const all = [...actions, ...pages, ...tasks, ...repos];
    if (!s) return [...actions.slice(0, 1), ...pages, ...tasks.slice(0, 6)];
    return all.filter((h) => match(h.label, s) || (h.hint && match(h.hint, s))).slice(0, 30);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, overview.data, projects.data]);

  useEffect(() => setAt(0), [q]);
  useEffect(() => { ref.current?.querySelector(`[data-at="${at}"]`)?.scrollIntoView({ block: 'nearest' }); }, [at]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => Math.min(i + 1, hits.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); hits[at]?.run(); }
  };

  let lastGroup = '';
  return (
    <dialog ref={ref} aria-label="Search and jump" onCancel={(e) => { e.preventDefault(); onClose(); }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="fd-dialog fd-center mx-auto mt-[12vh] w-[calc(100%-1.5rem)] max-w-xl overflow-hidden rounded-card border border-line bg-surface p-0 text-fg shadow-pop">
      {open && (
        <div onKeyDown={onKeyDown}>
          <div className="flex items-center gap-3 border-b border-line px-4">
            <Search aria-hidden className="h-4 w-4 text-muted" />
            <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks, projects and pages…"
              role="combobox" aria-expanded aria-controls="palette-list" aria-activedescendant={hits[at] ? `palette-${hits[at]!.id}` : undefined}
              className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-muted" />
            <Kbd>Esc</Kbd>
          </div>
          <ul id="palette-list" role="listbox" aria-label="Results" className="max-h-[50vh] overflow-y-auto p-2">
            {hits.length === 0 && <li className="px-3 py-8 text-center text-sm text-muted">Nothing matches “{q}”.</li>}
            {hits.map((h, i) => {
              const head = h.group !== lastGroup ? h.group : null;
              lastGroup = h.group;
              const Icon = h.icon;
              return (
                <li key={h.id} role="presentation">
                  {head && <div className="px-3 pb-1 pt-2 text-micro font-semibold uppercase tracking-wide text-muted">{head}</div>}
                  <div id={`palette-${h.id}`} role="option" aria-selected={i === at} data-at={i}
                    onMouseMove={() => setAt(i)} onClick={h.run}
                    className={clsx('flex cursor-pointer items-center gap-3 rounded-control px-3 py-2', i === at ? 'bg-accent/10' : '')}>
                    {Icon ? <Icon aria-hidden className={clsx('h-4 w-4 flex-shrink-0', i === at ? 'text-accent' : 'text-muted')} /> : <span aria-hidden className="h-4 w-4 flex-shrink-0 rounded-full border border-line" />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-fg">{h.label}</span>
                      {h.hint && <span className="block truncate text-xs text-muted">{h.hint}</span>}
                    </span>
                    {i === at && <CornerDownLeft aria-hidden className="h-3.5 w-3.5 text-muted" />}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex items-center gap-3 border-t border-line bg-surface-2/50 px-4 py-2 text-micro text-muted">
            <span><Kbd>↑</Kbd> <Kbd>↓</Kbd> move</span><span><Kbd>↵</Kbd> open</span><span className="ml-auto"><Kbd>⌘</Kbd> <Kbd>K</Kbd> anywhere</span>
          </div>
        </div>
      )}
    </dialog>
  );
}
