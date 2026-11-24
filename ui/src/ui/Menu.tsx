/**
 * Menu: a button that opens a short list of actions (a task's "More" actions). Arrow keys move,
 * Enter picks, Escape or a click outside closes and returns focus to the button.
 *
 *   <Menu label="More actions" trigger={<MoreHorizontal className="h-4 w-4" />}
 *     items={[{ label: 'Discard workspace', onSelect: discard, danger: true }]} />
 *
 * Tooltip: a short hint on hover and on keyboard focus, also given to screen readers.
 *
 *   <Tooltip text="Tokens used this week"><span>…</span></Tooltip>
 */

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import type { LucideIcon } from 'lucide-react';

export interface MenuItem {
  label: string;
  onSelect: () => void;
  icon?: LucideIcon;
  danger?: boolean;
  disabled?: boolean;
}

export function Menu({ label, trigger, items, align = 'end', className }: {
  label: string; trigger: ReactNode; items: MenuItem[]; align?: 'start' | 'end'; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const first = list.current?.querySelector<HTMLButtonElement>('[role=menuitem]:not([disabled])');
    first?.focus();
    const outside = (e: MouseEvent) => {
      if (!list.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, [open]);

  const close = () => { setOpen(false); button.current?.focus(); };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const all = [...(list.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not([disabled])') ?? [])];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); all[(i + 1) % all.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); all[(i - 1 + all.length) % all.length]?.focus(); }
    else if (e.key === 'Tab') setOpen(false);
  };

  return (
    <div className={clsx('relative inline-flex', className)}>
      <button ref={button} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)} className="inline-flex items-center justify-center rounded-control p-1.5 text-muted hover:bg-surface-2 hover:text-fg">
        {trigger}
      </button>
      {open && (
        <div ref={list} id={id} role="menu" aria-label={label} onKeyDown={onKeyDown}
          className={clsx('absolute top-full z-50 mt-1 min-w-[12rem] rounded-card border border-line bg-surface p-1 shadow-pop fd-pop', align === 'end' ? 'right-0' : 'left-0')}>
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.label} type="button" role="menuitem" disabled={item.disabled}
                onClick={() => { setOpen(false); item.onSelect(); }}
                className={clsx('flex w-full items-center gap-2 rounded-control px-2.5 py-2 text-left text-sm disabled:opacity-50',
                  item.danger ? 'text-danger hover:bg-danger/10 focus:bg-danger/10' : 'text-fg hover:bg-surface-2 focus:bg-surface-2')}>
                {Icon && <Icon aria-hidden className="h-4 w-4" />}
                {item.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Tooltip({ text, children, side = 'top' }: { text: string; children: ReactNode; side?: 'top' | 'bottom' }) {
  const id = useId();
  return (
    <span className="group relative inline-flex" aria-describedby={id}>
      {children}
      <span id={id} role="tooltip"
        className={clsx('pointer-events-none absolute left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-md bg-fg px-2 py-1 text-micro text-canvas opacity-0 shadow-pop transition-opacity delay-300',
          'group-hover:opacity-100 group-focus-within:opacity-100', side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5')}>
        {text}
      </span>
    </span>
  );
}
