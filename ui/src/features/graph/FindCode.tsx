/** Looking for code by what it does, across every project or inside one. The same search the agents are given code by. */

import { useState, type FormEvent } from 'react';
import clsx from 'clsx';
import { ChevronRight, Search, X } from 'lucide-react';
import { Badge, Button, cardClass, controlClass } from '../../ui';
import type { Found, FoundFile, Way } from './types';

const WAY: Record<Way, { label: string; why: string }> = {
  keyword: { label: 'Words', why: 'The words are in the code, its name or its path' },
  meaning: { label: 'Meaning', why: 'The code is about the same thing, in other words' },
  history: { label: 'Past changes', why: 'Commits described like this changed the file' },
  graph: { label: 'Neighbour', why: 'It imports, or is imported by, the files found' },
};

export function FindBar({ scope, busy, active, onFind, onClear }: { scope: string | null; busy: boolean; active: boolean; onFind: (q: string) => void; onClear: () => void }) {
  const [q, setQ] = useState('');
  const submit = (e: FormEvent) => { e.preventDefault(); if (q.trim().length >= 2) onFind(q.trim()); };
  return (
    <form role="search" onSubmit={submit} className="flex gap-2">
      <div className="relative min-w-0 flex-1">
        <Search aria-hidden className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} aria-label={scope ? `Find code in ${scope}` : 'Find code in every project'}
          placeholder={scope ? `Find code in ${scope}, in your own words` : 'Find code in every project: "where is the OTP sent", "loan offer expiry"'} className={clsx(controlClass(), 'pl-9 pr-9')} />
        {(q || active) && <button type="button" aria-label="Clear the search" onClick={() => { setQ(''); onClear(); }} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:text-fg"><X className="h-4 w-4" /></button>}
      </div>
      <Button type="submit" disabled={busy || q.trim().length < 2}>{busy ? 'Looking…' : 'Find'}</Button>
    </form>
  );
}

function Hit({ file, name }: { file: FoundFile; name: string | null }) {
  const [open, setOpen] = useState(false);
  const piece = file.pieces[0];
  const dir = file.path.split('/').slice(0, -1).join('/');
  return (
    <li className="rounded-xl border border-line">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex w-full items-start gap-2 rounded-xl px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60">
        <ChevronRight aria-hidden className={clsx('mt-0.5 h-4 w-4 flex-shrink-0 text-muted transition-transform', open && 'rotate-90')} />
        <span className="min-w-0 flex-1">
          <span className="block break-all text-sm font-semibold">{file.path.split('/').pop()}{piece?.symbol && <span className="font-normal text-muted"> · {piece.symbol}</span>}</span>
          <span className="block truncate text-xs text-muted" title={file.path}>{name ? `${name} · ` : ''}{dir || 'top level'}</span>
          <span className="mt-1.5 flex flex-wrap gap-1">{file.found.map((w) => <Badge key={w} title={WAY[w].why}>{WAY[w].label}</Badge>)}</span>
        </span>
      </button>
      {open && file.pieces.map((p) => (
        <div key={p.startLine} className="border-t border-line">
          <p className="px-3 pt-2 text-micro text-muted">Lines {p.startLine} to {p.endLine}</p>
          <pre className="max-h-72 overflow-auto px-3 pb-3 pt-1 font-mono text-xs leading-relaxed">{p.text}</pre>
        </div>
      ))}
    </li>
  );
}

export function FoundList({ found, query, nameOf }: { found: Found; query: string; nameOf: ((projectId: string) => string) | null }) {
  return (
    <section aria-label="Found code" className={clsx(cardClass('md'), 'space-y-3')}>
      <div>
        <h2 className="text-sm font-semibold" role="status">{found.files.length ? `${found.files.length} files for “${query}”` : `Nothing found for “${query}”`}</h2>
        <p className="mt-0.5 text-xs text-muted">{found.files.length === 0 ? 'Try the words the code would use, or fewer of them.' : found.byMeaning ? 'Best match first.' : 'Best match first. Search by meaning is not ready, so only words were matched.'}</p>
      </div>
      <ul className="max-h-[70vh] space-y-2 overflow-y-auto">{found.files.map((f) => <Hit key={`${f.projectId}:${f.path}`} file={f} name={nameOf ? nameOf(f.projectId) : null} />)}</ul>
    </section>
  );
}
