/**
 * Short messages that come and go: "Saved", "Could not start: …", "T-12 needs your decision".
 * Wrap the app in <ToastProvider>, then:
 *
 *   const toast = useToast();
 *   toast({ tone: 'ok', title: 'Saved' });
 *   toast({ tone: 'warn', title: 'Needs your decision', text: 'T-12 · Add CSV export', onClick: () => navigate('/tasks/T-12') });
 *
 * Bottom right on a wide screen; above the tab bar on a phone, never over the header. Read out
 * politely by screen readers; each closes by itself, or with its × button.
 */

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

export type ToastTone = 'info' | 'ok' | 'warn' | 'danger';

export interface ToastInput {
  tone?: ToastTone;
  title: string;
  text?: string;
  /** Clicking the toast does this (and closes it). */
  onClick?: () => void;
  /** Same key: a newer toast replaces the older one. */
  key?: string;
  /** Milliseconds before it closes by itself. */
  duration?: number;
}

interface Toast extends ToastInput { id: number; at: number }

const ICON = { info: Info, ok: CheckCircle2, warn: AlertTriangle, danger: XCircle } as const;
const TONE = { info: 'text-info', ok: 'text-ok', warn: 'text-warn', danger: 'text-danger' } as const;
const ToastContext = createContext<((t: ToastInput) => void) | null>(null);
let nextId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const show = useCallback((t: ToastInput) => {
    const toast: Toast = { ...t, id: nextId++, at: Date.now() };
    setToasts((prev) => [...prev.filter((p) => !t.key || p.key !== t.key), toast].slice(-4));
  }, []);
  const close = (id: number) => setToasts((prev) => prev.filter((t) => t.id !== id));

  useEffect(() => {
    if (toasts.length === 0) return;
    const timer = window.setInterval(() => setToasts((prev) => prev.filter((t) => Date.now() - t.at < (t.duration ?? 8000))), 500);
    return () => window.clearInterval(timer);
  }, [toasts.length]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div role="status" aria-live="polite"
        className="pointer-events-none fixed inset-x-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-[60] flex flex-col items-stretch gap-2 md:inset-x-auto md:bottom-4 md:right-4 md:w-96">
        <AnimatePresence initial={false}>
          {toasts.map((t) => {
            const tone = t.tone ?? 'info';
            const Icon = ICON[tone];
            return (
              <motion.div key={t.id} layout initial={{ opacity: 0, y: 12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.15 } }}
                className="pointer-events-auto flex items-start gap-2.5 rounded-card border border-line bg-surface/95 p-3 shadow-pop backdrop-blur">
                <Icon aria-hidden className={clsx('mt-0.5 h-4 w-4 flex-shrink-0', TONE[tone])} />
                {t.onClick ? (
                  <button type="button" onClick={() => { t.onClick!(); close(t.id); }} className="min-w-0 flex-1 rounded text-left">
                    <span className="block text-sm font-semibold text-fg">{t.title}</span>
                    {t.text && <span className="mt-0.5 block truncate text-xs text-muted">{t.text}</span>}
                  </button>
                ) : (
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-fg">{t.title}</p>
                    {t.text && <p className="mt-0.5 text-xs text-muted">{t.text}</p>}
                  </div>
                )}
                <button type="button" onClick={() => close(t.id)} aria-label="Dismiss" className="-m-1 rounded-control p-1 text-muted hover:bg-surface-2 hover:text-fg">
                  <X aria-hidden className="h-3.5 w-3.5" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): (t: ToastInput) => void {
  const show = useContext(ToastContext);
  if (!show) throw new Error('useToast needs a <ToastProvider> above it');
  return show;
}
