/**
 * Table: rows of facts (runs, tickets, checks). Scrolls sideways on a narrow screen instead of
 * squeezing. Numbers line up on the right with `numeric`.
 *
 *   <Table caption="Runs"><thead><tr><Th>Agent</Th><Th numeric>Tokens</Th></tr></thead>
 *     <tbody><tr><Td>Builder</Td><Td numeric>12k</Td></tr></tbody></Table>
 */

import type { ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import clsx from 'clsx';

export function Table({ caption, children, className }: { caption?: string; children: ReactNode; className?: string }) {
  return (
    <div className={clsx('overflow-x-auto rounded-card border border-line bg-surface', className)}>
      <table className="w-full border-collapse text-sm">
        {caption && <caption className="sr-only">{caption}</caption>}
        {children}
      </table>
    </div>
  );
}

export function Th({ numeric, className, ...rest }: ThHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return <th scope="col" className={clsx('whitespace-nowrap border-b border-line bg-surface-2/60 px-3 py-2 text-xs font-semibold text-muted', numeric ? 'text-right' : 'text-left', className)} {...rest} />;
}

export function Td({ numeric, className, ...rest }: TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return <td className={clsx('border-b border-line/70 px-3 py-2 align-top text-fg', numeric && 'text-right tabular-nums', className)} {...rest} />;
}
