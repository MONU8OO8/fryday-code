/**
 * Tabs: one row of views over the same thing (a task's Chat, Flow, Tests…). Arrow keys move
 * between tabs, Home and End jump to the ends. Render the open view in <TabPanel>.
 *
 *   <Tabs label="Task views" value={tab} onChange={setTab} tabs={[{ id: 'chat', label: 'Chat' }, …]} />
 *   <TabPanel id="chat" value={tab}>…</TabPanel>
 *
 * Segmented: a small set of exclusive choices (Board | List), shown as one pill.
 */

import { useId, useRef, type ReactNode } from 'react';
import clsx from 'clsx';
import type { LucideIcon } from 'lucide-react';

export interface TabItem<T extends string> {
  id: T;
  label: string;
  icon?: LucideIcon;
  /** A small number after the label (open questions, failing checks). */
  count?: number;
}

const idsFor = (base: string, id: string) => ({ tab: `${base}-tab-${id}`, panel: `${base}-panel-${id}` });

function useArrowKeys<T extends string>(items: Array<{ id: T }>, value: T, onChange: (v: T) => void) {
  const refs = useRef(new Map<T, HTMLButtonElement | null>());
  const onKeyDown = (e: React.KeyboardEvent) => {
    const i = items.findIndex((t) => t.id === value);
    const next = e.key === 'ArrowRight' ? (i + 1) % items.length : e.key === 'ArrowLeft' ? (i - 1 + items.length) % items.length
      : e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    const id = items[next]!.id;
    onChange(id);
    refs.current.get(id)?.focus();
  };
  return { refs, onKeyDown };
}

export function Tabs<T extends string>({ tabs, value, onChange, label, idBase, className }: {
  tabs: Array<TabItem<T>>; value: T; onChange: (v: T) => void; label: string;
  /** Shared with TabPanel so each panel is labelled by its tab. */
  idBase?: string; className?: string;
}) {
  const fallback = useId();
  const base = idBase ?? fallback;
  const { refs, onKeyDown } = useArrowKeys(tabs, value, onChange);
  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown}
      className={clsx('flex gap-1 overflow-x-auto border-b border-line [scrollbar-width:none]', className)}>
      {tabs.map((t) => {
        const on = t.id === value;
        const Icon = t.icon;
        const ids = idsFor(base, t.id);
        return (
          <button key={t.id} ref={(el) => { refs.current.set(t.id, el); }} type="button" role="tab" id={ids.tab} aria-controls={ids.panel}
            aria-selected={on} tabIndex={on ? 0 : -1} onClick={() => onChange(t.id)}
            className={clsx('relative -mb-px inline-flex flex-shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition-colors',
              on ? 'border-accent font-semibold text-fg' : 'border-transparent text-muted hover:text-fg')}>
            {Icon && <Icon aria-hidden className="h-4 w-4" />}
            {t.label}
            {t.count !== undefined && t.count > 0 && (
              <span className={clsx('rounded-full px-1.5 text-micro font-semibold', on ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted')}>{t.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel<T extends string>({ id, value, idBase, children, className }: { id: T; value: T; idBase: string; children: ReactNode; className?: string }) {
  if (id !== value) return null;
  const ids = idsFor(idBase, id);
  return <div role="tabpanel" id={ids.panel} aria-labelledby={ids.tab} tabIndex={0} className={clsx('focus-visible:outline-none', className)}>{children}</div>;
}

export function Segmented<T extends string>({ options, value, onChange, label, size = 'md' }: {
  options: Array<{ id: T; label: string; icon?: LucideIcon }>; value: T; onChange: (v: T) => void; label: string; size?: 'sm' | 'md';
}) {
  const { refs, onKeyDown } = useArrowKeys(options, value, onChange);
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onKeyDown} className="inline-flex rounded-control border border-line bg-surface-2 p-0.5">
      {options.map((o) => {
        const on = o.id === value;
        const Icon = o.icon;
        return (
          <button key={o.id} ref={(el) => { refs.current.set(o.id, el); }} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1}
            onClick={() => onChange(o.id)}
            className={clsx('inline-flex items-center gap-1.5 rounded-[0.5rem] font-medium transition-all', size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-3 py-1 text-sm',
              on ? 'bg-surface text-fg shadow-card' : 'text-muted hover:text-fg')}>
            {Icon && <Icon aria-hidden className="h-3.5 w-3.5" />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
