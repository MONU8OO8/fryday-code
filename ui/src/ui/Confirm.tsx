/**
 * Ask before doing something that cannot be undone, in the app's own dialog (never
 * window.confirm). Wrap the app in <ConfirmProvider>, then:
 *
 *   const confirm = useConfirm();
 *   if (await confirm({ title: 'Stop T-12?', text: 'Agents stop; nothing is undone.', confirm: 'Stop', danger: true })) …
 */

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import Dialog from './Dialog';
import Button from './Button';

export interface ConfirmOptions {
  title: ReactNode;
  text?: ReactNode;
  /** The yes button's label. */
  confirm?: string;
  cancel?: string;
  /** A red yes button, for removing or stopping. */
  danger?: boolean;
}

type Ask = (opts: ConfirmOptions) => Promise<boolean>;
const ConfirmContext = createContext<Ask | null>(null);
let mounted: Ask | null = null;

const DANGER = /^(stop|remove|delete|forget|revert|sign out|discard|close)\b/i;

/**
 * The same dialog from code outside a component's hooks: the first paragraph of `message` is
 * the title, the rest the text. A message that starts with Stop, Remove, Delete… gets a red yes.
 */
export function askConfirm(message: string, opts: Partial<ConfirmOptions> = {}): Promise<boolean> {
  const [first, ...rest] = message.split('\n\n');
  // No paragraph break: the first sentence is the title, the rest is said under it.
  const cut = rest.length ? -1 : first!.search(/[?.!]\s/);
  const title = cut > 0 ? first!.slice(0, cut + 1) : first!;
  const text = [cut > 0 ? first!.slice(cut + 2) : '', ...rest].filter(Boolean).join('\n\n');
  const ask = mounted;
  if (!ask) return Promise.resolve(false);
  return ask({ title, text: text ? <span className="whitespace-pre-line">{text}</span> : undefined, danger: DANGER.test(title), confirm: opts.confirm ?? 'Yes', ...opts });
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((yes: boolean) => void) | null>(null);
  const ask = useCallback<Ask>((o) => new Promise<boolean>((resolve) => {
    resolver.current?.(false);
    resolver.current = resolve;
    setOpts(o);
  }), []);
  const answer = (yes: boolean) => {
    resolver.current?.(yes);
    resolver.current = null;
    setOpts(null);
  };
  mounted = ask;
  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      <Dialog open={opts !== null} onClose={() => answer(false)} size="sm" title={opts?.title ?? ''}
        footer={<>
          {/* A risky yes is never one Enter away: focus starts on Cancel. */}
          <Button variant="secondary" onClick={() => answer(false)} data-autofocus={opts?.danger ? true : undefined}>{opts?.cancel ?? 'Cancel'}</Button>
          <Button variant={opts?.danger ? 'danger' : 'primary'} onClick={() => answer(true)} data-autofocus={opts?.danger ? undefined : true}>{opts?.confirm ?? 'Continue'}</Button>
        </>}>
        {opts?.text && <p className="text-muted">{opts.text}</p>}
      </Dialog>
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): Ask {
  const ask = useContext(ConfirmContext);
  if (!ask) throw new Error('useConfirm needs a <ConfirmProvider> above it');
  return ask;
}
