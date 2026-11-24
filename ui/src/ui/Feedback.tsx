/**
 * What a screen shows while it waits, when something went wrong, and small status marks.
 *
 *   <Skeleton className="h-4 w-40" />            a grey bar where text will be
 *   <SkeletonRows rows={5} />                    a list that is loading
 *   <Spinner label="Saving" />                   a small turning circle, named for screen readers
 *   <Alert tone="danger" title="Could not load" onRetry={refetch}>{message}</Alert>
 *   <StatusDot tone="ok" pulse />                a live marker
 *   <Kbd>⌘K</Kbd>                                a key
 */

import type { ReactNode } from 'react';
import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, Info, RotateCw, XCircle } from 'lucide-react';
import Button from './Button';

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={clsx('block animate-pulse rounded-md bg-surface-2', className)} />;
}

export function SkeletonRows({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div role="status" aria-label="Loading" className={clsx('space-y-2', className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-card border border-line bg-surface p-3">
          <Skeleton className="h-8 w-8 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function Spinner({ label = 'Loading', className }: { label?: string; className?: string }) {
  return (
    <span role="status" className={clsx('inline-flex items-center', className)}>
      <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4 animate-spin text-current">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
        <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <span className="sr-only">{label}</span>
    </span>
  );
}

export type AlertTone = 'info' | 'ok' | 'warn' | 'danger';
const ALERT = {
  info: { icon: Info, cls: 'border-info/30 bg-info/[0.06] text-info' },
  ok: { icon: CheckCircle2, cls: 'border-ok/30 bg-ok/[0.06] text-ok' },
  warn: { icon: AlertTriangle, cls: 'border-warn/30 bg-warn/[0.07] text-warn' },
  danger: { icon: XCircle, cls: 'border-danger/30 bg-danger/[0.06] text-danger' },
} as const;

export function Alert({ tone = 'info', title, children, onRetry, action, className }: {
  tone?: AlertTone; title?: ReactNode; children?: ReactNode;
  /** Shows a "Try again" button. */
  onRetry?: () => void;
  action?: ReactNode; className?: string;
}) {
  const { icon: Icon, cls } = ALERT[tone];
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={clsx('flex items-start gap-3 rounded-card border px-4 py-3', cls, className)}>
      <Icon aria-hidden className="mt-0.5 h-4 w-4 flex-shrink-0" />
      <div className="min-w-0 flex-1 text-sm">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={clsx('text-fg/80 break-words', title && 'mt-0.5')}>{children}</div>}
      </div>
      {(onRetry || action) && (
        <div className="flex flex-shrink-0 items-center gap-2">
          {action}
          {onRetry && <Button size="sm" variant="secondary" icon={<RotateCw aria-hidden className="h-3.5 w-3.5" />} onClick={onRetry}>Try again</Button>}
        </div>
      )}
    </div>
  );
}

export type DotTone = 'neutral' | 'accent' | 'ok' | 'warn' | 'danger';
const DOT = { neutral: 'bg-muted', accent: 'bg-accent', ok: 'bg-ok', warn: 'bg-warn', danger: 'bg-danger' } as const;

export function StatusDot({ tone = 'neutral', pulse = false, className }: { tone?: DotTone; pulse?: boolean; className?: string }) {
  return (
    <span aria-hidden className={clsx('relative inline-flex h-2 w-2 flex-shrink-0', className)}>
      {pulse && <span className={clsx('absolute inset-0 animate-ping rounded-full opacity-60', DOT[tone])} />}
      <span className={clsx('relative inline-flex h-2 w-2 rounded-full', DOT[tone])} />
    </span>
  );
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return <kbd className={clsx('rounded border border-line bg-surface-2 px-1.5 py-px font-sans text-micro font-medium text-muted', className)}>{children}</kbd>;
}
