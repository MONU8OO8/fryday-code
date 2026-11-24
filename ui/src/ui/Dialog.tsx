/**
 * Dialog and Sheet: a native <dialog> opened as a modal. The browser keeps keyboard focus
 * inside it, makes the page behind it inert, closes it on Escape and returns focus to where
 * it was. A click on the dimmed backdrop closes it too. The element marked data-autofocus
 * gets focus when it opens (else the first control does).
 *
 *   <Dialog open={open} onClose={close} title="Delete this project?" footer={<Button …/>}>…</Dialog>
 *   <Sheet open={open} onClose={close} title="Run details">…</Sheet>   side panel; a bottom sheet on a phone
 */

import { useEffect, useId, useRef, type ReactNode } from 'react';
import clsx from 'clsx';
import { X } from 'lucide-react';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** One line under the title. */
  description?: ReactNode;
  children?: ReactNode;
  /** Buttons at the bottom, right-aligned. */
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const WIDTH = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-4xl' } as const;

function useModal(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    // The dialog leaves the page when it closes, so the browser cannot hand focus back itself.
    const opener = document.activeElement as HTMLElement | null;
    const el = ref.current;
    if (el && !el.open) {
      el.showModal();
      el.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }
    return () => { if (opener?.isConnected) opener.focus(); };
  }, [open]);
  const props = {
    ref,
    onCancel: (e: React.SyntheticEvent) => { e.preventDefault(); close.current(); },
    // A click whose target is the <dialog> itself landed on the backdrop, outside the panel.
    onMouseDown: (e: React.MouseEvent<HTMLDialogElement>) => { if (e.target === e.currentTarget) close.current(); },
  };
  return props;
}

function Head({ id, title, description, onClose }: { id: string; title: ReactNode; description?: ReactNode; onClose: () => void }) {
  return (
    <div className="flex items-start gap-3 border-b border-line px-5 py-4">
      <div className="min-w-0 flex-1">
        <h2 id={id} className="text-heading text-fg">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      </div>
      <button type="button" onClick={onClose} aria-label="Close" className="-mr-1 rounded-control p-1.5 text-muted hover:bg-surface-2 hover:text-fg">
        <X aria-hidden className="h-4 w-4" />
      </button>
    </div>
  );
}

export default function Dialog({ open, onClose, title, description, children, footer, size = 'md', className }: DialogProps) {
  const modal = useModal(open, onClose);
  const id = useId();
  if (!open) return null;
  return (
    <dialog {...modal} aria-labelledby={id}
      className={clsx('fd-dialog fd-center m-auto w-[calc(100%-1.5rem)] rounded-card border border-line bg-surface p-0 text-fg shadow-pop', WIDTH[size], className)}>
      <Head id={id} title={title} description={description} onClose={onClose} />
      {children && <div className="max-h-[70vh] overflow-y-auto px-5 py-4 text-sm">{children}</div>}
      {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-surface-2/50 px-5 py-3">{footer}</div>}
    </dialog>
  );
}

export interface SheetProps extends Omit<DialogProps, 'size'> {
  /** Width of the side panel on a wide screen. */
  width?: 'md' | 'lg' | 'xl';
}

const SIDE = { md: 'md:w-[28rem]', lg: 'md:w-[36rem]', xl: 'md:w-[48rem]' } as const;

/** A panel from the right on a wide screen, rising from the bottom on a phone. */
export function Sheet({ open, onClose, title, description, children, footer, width = 'lg', className }: SheetProps) {
  const modal = useModal(open, onClose);
  const id = useId();
  if (!open) return null;
  return (
    <dialog {...modal} aria-labelledby={id}
      className={clsx(
        'fd-dialog fd-sheet m-0 flex max-h-none max-w-none flex-col border-line bg-surface p-0 text-fg shadow-pop',
        'mt-auto h-[88vh] w-full rounded-t-card border-t md:ml-auto md:mt-0 md:h-full md:rounded-none md:border-l md:border-t-0',
        SIDE[width], className,
      )}>
      <div aria-hidden className="mx-auto mt-2 h-1 w-10 rounded-full bg-line md:hidden" />
      <Head id={id} title={title} description={description} onClose={onClose} />
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-sm">{children}</div>
      {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">{footer}</div>}
    </dialog>
  );
}

/**
 * The sheet's frame without its title bar, for a panel that draws its own header (the run
 * drawer). Same behaviour: modal, Escape and the backdrop close it, focus comes back.
 */
export function SheetFrame({ open, onClose, label, children, className }: { open: boolean; onClose: () => void; label: string; children: ReactNode; className?: string }) {
  const modal = useModal(open, onClose);
  if (!open) return null;
  return (
    <dialog {...modal} aria-label={label}
      className={clsx(
        'fd-dialog fd-sheet m-0 flex max-h-none max-w-none flex-col border-line bg-surface p-0 text-fg shadow-pop',
        'mt-auto h-[88vh] w-full rounded-t-card border-t md:ml-auto md:mt-0 md:h-full md:w-[42rem] md:rounded-none md:border-l md:border-t-0', className,
      )}>
      {children}
    </dialog>
  );
}
