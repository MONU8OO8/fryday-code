/**
 * Graph: how the owner's projects fit together, and where things are in them. The map shows who
 * calls whom, read from each production branch; a project opens into a map of its own folders;
 * and code can be found across all of them by what it does. The owner confirms or removes links.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { List, Network, Plus } from 'lucide-react';
import { FindBar, FoundList } from '../features/graph/FindCode';
import CodeMapView from '../features/graph/CodeMapView';
import ServiceMap from '../features/graph/ServiceMap';
import { PanelHead, ProjectPanel, ServicePanel, Steps } from '../features/graph/panels';
import { CERTAINTY, certaintyOf, count, type Certainty, type CodeMap, type Found, type Graph, type Selection } from '../features/graph/types';
import { useCoreApi, useSse } from '../hooks/useSse';
import { useThrottle } from '../hooks/useThrottle';
import { Badge, Button, EmptyState, PageHeader, Segmented, buttonClass, cardClass, controlClass } from '../ui';
import { errorText } from '../data/apiError';

const SUBTITLE = 'How your projects call each other, read from their production code. Agents start from this map.';

export default function GraphView() {
  const api = useCoreApi();
  const [graph, setGraph] = useState<Graph | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Selection>(null);
  const [version, setVersion] = useState(0);
  const [newService, setNewService] = useState('');
  const [hidden, setHidden] = useState<Set<Certainty>>(new Set());
  const [outside, setOutside] = useState(false);
  const [mode, setMode] = useState<'map' | 'list'>(() => (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 767px)').matches ? 'list' : 'map'));
  const [code, setCode] = useState<CodeMap | null>(null);
  const [find, setFind] = useState<{ query: string; found: Found } | null>(null);
  const [finding, setFinding] = useState(false);

  const load = () => api.get('/graph').then((d: Partial<Graph>) => {
    setGraph({ projects: d.projects ?? [], services: d.services ?? [], links: d.links ?? [] });
    setVersion((v) => v + 1);
  }).catch((err) => setError(errorText(err)));
  useEffect(() => { void load(); }, []);
  const reload = useThrottle(() => { void load(); }, 1500);
  useSse('/api/events', (ev) => { if (ev['type'] === 'graph_updated') reload(); });

  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try { await fn(); await load(); } catch (err) { setError(errorText(err)); }
  };
  const openCode = (projectId: string) => {
    setError(null);
    api.get(`/graph/projects/${encodeURIComponent(projectId)}/code`).then((m: CodeMap) => { setCode(m); setSelected(null); setFind(null); }).catch((err) => setError(errorText(err)));
  };
  const closeCode = () => { setSelected(code ? { kind: 'node', id: `project:${code.projectId}` } : null); setCode(null); setFind(null); };
  const look = (query: string) => {
    setFinding(true); setError(null);
    api.get(`/graph/search?q=${encodeURIComponent(query)}${code ? `&project=${encodeURIComponent(code.projectId)}` : ''}`)
      .then((found: Found) => { setFind({ query, found }); setSelected(null); }).catch((err) => setError(errorText(err))).finally(() => setFinding(false));
  };

  const labelOf = useMemo(() => {
    const m = new Map((graph?.services ?? []).map((n) => [n.id, n.label]));
    return (id: string) => m.get(id) ?? id.replace(/^(project|ext):/, '');
  }, [graph]);
  const links = useMemo(() => (graph?.links ?? []).filter((l) => !hidden.has(certaintyOf(l)) && (outside || !l.to.startsWith('ext:'))), [graph, hidden, outside]);
  const hits = useMemo(() => {
    if (!find || code) return null;
    const m = new Map<string, number>();
    for (const f of find.found.files) m.set(f.projectId, (m.get(f.projectId) ?? 0) + 1);
    return m;
  }, [find, code]);

  // Projects with a task being worked on right now pulse on the map.
  const [working, setWorking] = useState<string[]>([]);
  const loadWorking = () => api.get('/tasks/overview').then((d: { tasks?: Array<{ group: string; projectName: string | null }> }) =>
    setWorking([...new Set((d.tasks ?? []).filter((t) => t.group === 'working' && t.projectName).map((t) => t.projectName!))])).catch(() => {});
  useEffect(() => { void loadWorking(); }, []);
  const reloadWorking = useThrottle(() => { void loadWorking(); }, 3000);
  useSse('/api/events', (ev) => { if (String(ev['type']).startsWith('task_') || ev['type'] === 'run_started' || ev['type'] === 'run_exit') reloadWorking(); });
  const busy = useMemo(() => new Set((graph?.projects ?? []).filter((p) => working.includes(p.name)).map((p) => p.id)), [graph, working]);

  // On a phone the details stand above the list: bring them into view when something is picked.
  const aside = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if ((selected || find) && window.matchMedia?.('(max-width: 1023px)').matches) aside.current?.scrollIntoView({ block: 'start' });
  }, [selected, find]);

  if (graph && graph.projects.length === 0) {
    return (
      <div className="p-4 md:p-6 max-w-6xl mx-auto">
        <PageHeader title="Graph" subtitle={SUBTITLE} />
        <div className={clsx(cardClass('none'), 'mt-5')}>
          <EmptyState icon={<Network className="w-5 h-5" />} title="No projects yet"
            text="Add your projects in Setup. FryDay reads each one's production branch and draws who calls whom."
            action={<Link to="/settings/projects" className={buttonClass('primary', 'sm')}>Add a project</Link>} />
        </div>
      </div>
    );
  }

  const toggle = (c: Certainty) => setHidden((h) => { const n = new Set(h); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  const link = selected?.kind === 'link' ? graph?.links.find((l) => l.from === selected.from && l.to === selected.to) : undefined;
  const node = selected?.kind === 'node' ? graph?.services.find((n) => n.id === selected.id) : undefined;
  const area = selected?.kind === 'area' ? code?.areas.find((a) => a.id === selected.id) : undefined;
  const unread = (graph?.projects ?? []).filter((p) => !p.scan || p.scan.error);
  const outsiders = (graph?.services ?? []).filter((n) => n.kind === 'external_service').length;
  const guesses = (graph?.links ?? []).filter((l) => certaintyOf(l) === 'guess' && !l.to.startsWith('ext:'));

  const details: ReactNode = node?.kind === 'project' && node.projectId && graph ? (
    <ProjectPanel key={`${node.id}:${version}`} projectId={node.projectId} node={node} graph={graph} labelOf={labelOf} act={act} onClose={() => setSelected(null)} onOpenCode={() => openCode(node.projectId!)} />
  ) : node && graph ? (
    <ServicePanel key={`${node.id}:${version}`} node={node} graph={graph} labelOf={labelOf} act={act} onClose={() => setSelected(null)} />
  ) : link ? (
    <section className={cardClass('md')} aria-label="Link">
      <PanelHead title={`${labelOf(link.from)} → ${labelOf(link.to)}`} onClose={() => setSelected(null)}><p className="mt-1 text-xs text-muted">{CERTAINTY[certaintyOf(link)].label} · through {count(link.via.length, 'route')} or address{link.via.length === 1 ? '' : 'es'}</p></PanelHead>
      <Steps link={link} act={act} />
    </section>
  ) : area && code ? (
    <section className={clsx(cardClass('md'), 'space-y-4')} aria-label={`Folder ${area.id}`}>
      <PanelHead title={area.id.split('/').pop()!} onClose={() => setSelected(null)}><p className="mt-1 break-all text-xs text-muted">{area.id} · {count(area.files, 'file')}</p></PanelHead>
      {([['Uses', code.links.filter((l) => l.from === area.id).map((l) => [l.to, l.imports] as const)], ['Used by', code.links.filter((l) => l.to === area.id).map((l) => [l.from, l.imports] as const)]] as const).map(([title, list]) => (
        <div key={title}>
          <h3 className="text-xs font-semibold text-muted">{title}</h3>
          {list.length ? <ul className="mt-1 space-y-1">{list.slice(0, 8).map(([id, n]) => (
            <li key={id}><button type="button" onClick={() => setSelected({ kind: 'area', id })} title={id} className="flex w-full items-center gap-2 rounded text-left text-sm hover:text-accent"><span className="min-w-0 flex-1 truncate">{id.split('/').slice(-2).join('/')}</span><span className="text-xs text-muted">{n}</span></button></li>
          ))}</ul> : <p className="mt-1 text-sm text-muted">No other folder.</p>}
        </div>
      ))}
      {area.top.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold text-muted">Files that matter most here</h3>
          <ul className="mt-1 space-y-1.5">{area.top.map((f) => <li key={f.path} title={f.path}><span className="block break-all text-sm">{f.path.split('/').pop()}</span><span className="text-micro text-muted">used by {count(f.usedBy, 'file')} · changed {count(f.changes, 'time')}</span></li>)}</ul>
        </div>
      )}
    </section>
  ) : null;

  return (
    <div className="p-3 sm:p-4 md:p-6 max-w-[96rem] mx-auto space-y-4">
      <PageHeader title="Graph" subtitle={SUBTITLE} />
      <FindBar key={code?.projectId ?? 'all'} scope={code ? labelOf(`project:${code.projectId}`) : null} busy={finding} active={find !== null} onFind={look} onClear={() => setFind(null)} />
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {unread.length > 0 && !code && (
        <details className="text-sm text-muted">
          <summary className="cursor-pointer"><Badge tone="warn">{count(unread.length, 'project')} not read</Badge></summary>
          <ul className="mt-2 space-y-1">{unread.map((p) => <li key={p.id}><span className="text-fg">{p.name}</span>{p.scan?.error ? `: ${p.scan.error}` : ': waiting its turn'}</li>)}</ul>
        </details>
      )}

      <div className="grid grid-cols-1 items-start gap-4 [overflow-anchor:none] lg:grid-cols-[minmax(0,1fr)_23rem]">
        <section className={clsx(cardClass('none'), 'overflow-hidden')} aria-label={code ? 'Code map' : 'Service graph'}>
          {code ? (
            <CodeMapView map={code} name={labelOf(`project:${code.projectId}`)} selected={selected} onSelect={setSelected} onBack={closeCode} hits={find ? find.found.files.map((f) => f.path) : null} />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2.5 sm:px-4">
                {(Object.keys(CERTAINTY) as Certainty[]).map((c) => (
                  <button key={c} type="button" onClick={() => toggle(c)} aria-pressed={!hidden.has(c)} title={`${hidden.has(c) ? 'Show' : 'Hide'} ${CERTAINTY[c].label.toLowerCase()} links`}
                    className={clsx('inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs transition-opacity', hidden.has(c) && 'opacity-40')}>
                    <svg width="20" height="6" aria-hidden><line x1="0" y1="3" x2="20" y2="3" className={CERTAINTY[c].stroke} strokeWidth="2.5" strokeDasharray={c === 'guess' ? '5 4' : undefined} /></svg>
                    {CERTAINTY[c].label}
                  </button>
                ))}
                {outsiders > 0 && <button type="button" onClick={() => setOutside((v) => !v)} aria-pressed={outside} className={clsx('rounded-full border border-line px-2.5 py-1 text-xs', outside ? 'bg-accent/10 text-accent' : 'text-muted')}>Outside services ({outsiders})</button>}
                <div className="ml-auto"><Segmented label="View" size="sm" value={mode} onChange={setMode} options={[{ id: 'map', label: 'Map', icon: Network }, { id: 'list', label: 'List', icon: List }]} /></div>
              </div>
              {graph && mode === 'map' && <ServiceMap graph={graph} links={links} showOutside={outside} selected={selected} onSelect={setSelected} labelOf={labelOf} busy={busy} hits={hits} />}
              {graph && mode === 'list' && (
                <ul className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-2 sm:p-4">
                  {graph.services.filter((n) => (outside || n.kind === 'project') && (!hits || hits.has(n.projectId ?? ''))).sort((a, b) => a.label.localeCompare(b.label)).map((n) => {
                    const calls = links.filter((l) => l.from === n.id);
                    const calledBy = links.filter((l) => l.to === n.id);
                    const on = selected?.kind === 'node' && selected.id === n.id;
                    return (
                      <li key={n.id}>
                        <button type="button" onClick={() => setSelected({ kind: 'node', id: n.id })} aria-pressed={on} className={clsx('h-full w-full rounded-xl border px-3 py-2.5 text-left transition-colors', on ? 'border-accent bg-accent/5' : 'border-line hover:border-accent/40')}>
                          <span className="flex items-center gap-2 text-sm font-semibold">{n.label}{busy.has(n.projectId ?? '') && <Badge tone="accent" dot>Working</Badge>}{hits?.get(n.projectId ?? '') && <Badge tone="accent">{hits.get(n.projectId ?? '')} found</Badge>}</span>
                          <span className="mt-1 block text-xs text-muted">{calls.length ? `Calls ${calls.map((l) => labelOf(l.to)).join(', ')}` : 'Calls nothing it knows of'}{calledBy.length ? `. Called by ${calledBy.map((l) => labelOf(l.from)).join(', ')}` : ''}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </section>

        <aside ref={aside} className={clsx('scroll-mt-4 space-y-4', (details || find) && 'order-first lg:order-none')} aria-label="Details">
          {details}
          {!details && find && <FoundList found={find.found} query={find.query} nameOf={code ? null : (id) => labelOf(`project:${id}`)} />}
          {details && find && <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>Back to what was found</Button>}
          {!details && !find && !code && graph && (
            <section className={clsx(cardClass('md'), 'space-y-4')}>
              <div>
                <h2 className="text-sm font-semibold">{count(graph.projects.length, 'project')}, {count(graph.links.filter((l) => !l.to.startsWith('ext:')).length, 'link')} between them</h2>
                <p className="mt-1 text-sm text-muted">Point at a project to see its calls. Pick it for the routes behind them and the map of its code.</p>
              </div>
              {guesses.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-muted">Guesses to check</h3>
                  <p className="mt-0.5 text-xs text-muted">Only names suggest these. Confirm or remove them, and agents can rely on the map.</p>
                  <ul className="mt-2 space-y-1">{guesses.slice(0, 6).map((l) => <li key={`${l.from}→${l.to}`}><button type="button" onClick={() => setSelected({ kind: 'link', from: l.from, to: l.to })} className="w-full truncate rounded text-left text-sm hover:text-accent">{labelOf(l.from)} → {labelOf(l.to)}</button></li>)}</ul>
                  {guesses.length > 6 && <p className="mt-1 text-xs text-muted">and {guesses.length - 6} more, dashed on the map</p>}
                </div>
              )}
              <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); const label = newService.trim(); if (label) void act(() => api.post('/graph/services', { label })).then(() => { setNewService(''); setOutside(true); }); }}>
                <input aria-label="New outside service" placeholder="Add an outside service" value={newService} onChange={(e) => setNewService(e.target.value)} className={controlClass()} />
                <Button type="submit" size="sm" variant="secondary" disabled={!newService.trim()}><Plus aria-hidden className="w-3.5 h-3.5" />Add</Button>
              </form>
            </section>
          )}
          {!details && !find && code && <section className={cardClass('md')}><p className="text-sm text-muted">Pick a folder to see what it uses, what uses it, and the files that matter most in it.</p></section>}
        </aside>
      </div>
    </div>
  );
}
