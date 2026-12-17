/** What the Graph page says about a picked project, outside service or link, with the owner's edits. */

import { useEffect, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { Check, ChevronRight, LayoutGrid, RefreshCw, Trash2, X } from 'lucide-react';
import { useCoreApi } from '../../hooks/useSse';
import { ago } from '../../plain';
import { Badge, Button, TabPanel, Tabs, buttonClass, cardClass, controlClass } from '../../ui';
import { CERTAINTY, certaintyOf, count, type Act, type Graph, type GraphNode, type Panel, type ServiceLink } from './types';

export function PanelHead({ title, onClose, children }: { title: string; onClose: () => void; children?: ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-semibold break-words">{title}</h2>
        {children}
      </div>
      <button type="button" onClick={onClose} aria-label="Close details" className={buttonClass('ghost', 'sm')}><X aria-hidden className="w-3.5 h-3.5" /></button>
    </div>
  );
}

const FIRST = 8;

/** What a link between two projects stands on: the routes called and the addresses used, each with where it was seen. */
export function Steps({ link, act }: { link: ServiceLink; act: Act }) {
  const api = useCoreApi();
  const [all, setAll] = useState(false);
  const steps = all ? link.via : link.via.slice(0, FIRST);
  return (
    <>
      <ul className="mt-2 divide-y divide-line/60">
        {steps.map((s) => {
          const c = certaintyOf(s);
          const edge = { from: s.from, to: s.to, kind: s.kind };
          return (
            <li key={`${s.from}|${s.to}|${s.kind}`} className="group/step flex items-center gap-2 py-1.5">
              <span aria-hidden className={clsx('h-1.5 w-1.5 flex-shrink-0 rounded-full', c === 'confirmed' ? 'bg-ok' : c === 'seen' ? 'bg-accent' : 'bg-warn')} />
              <span className="min-w-0 flex-1">
                <span className="block break-all font-mono text-xs">{s.label}<span className="sr-only">, {CERTAINTY[c].label}</span></span>
                {s.files?.[0] && <span className="block truncate text-micro text-muted" title={s.files.join('\n')}>in {s.files[0]}{s.files.length > 1 ? ` and ${s.files.length - 1} more` : ''}</span>}
              </span>
              {!s.confirmed && <button type="button" aria-label={`Confirm ${s.label}`} title="Confirm: this is right" onClick={() => void act(() => api.post('/graph/edges/confirm', edge))} className="rounded-lg p-1.5 text-muted hover:bg-ok/10 hover:text-ok"><Check aria-hidden className="h-3.5 w-3.5" /></button>}
              <button type="button" aria-label={`Remove the link through ${s.label}`} title="Remove: this is wrong" onClick={() => void act(() => api.post('/graph/edges/delete', edge))} className="rounded-lg p-1.5 text-muted hover:bg-danger/10 hover:text-danger"><Trash2 aria-hidden className="h-3.5 w-3.5" /></button>
            </li>
          );
        })}
      </ul>
      {link.via.length > FIRST && <button type="button" className="mt-1 text-xs text-accent hover:underline" onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show all ${link.via.length}`}</button>}
    </>
  );
}

/** One neighbour, closed until it is asked for: a busy project calls another through a hundred routes. */
function Neighbour({ link, name, act }: { link: ServiceLink; name: string; act: Act }) {
  const c = certaintyOf(link);
  return (
    <details className="group rounded-xl border border-line px-3 py-2 open:bg-surface-2/40">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="h-3.5 w-3.5 flex-shrink-0 text-muted transition-transform group-open:rotate-90" />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        <span className="text-xs font-normal text-muted">{link.via.length}</span>
        <span title={CERTAINTY[c].label} className={clsx('h-2 w-2 rounded-full', c === 'confirmed' ? 'bg-ok' : c === 'seen' ? 'bg-accent' : 'bg-warn')} />
      </summary>
      <Steps link={link} act={act} />
    </details>
  );
}

function Rename({ node, act }: { node: GraphNode; act: Act }) {
  const api = useCoreApi();
  const [label, setLabel] = useState(node.label);
  return (
    <form className="mt-3 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (label.trim() && label !== node.label) void act(() => api.patch('/graph/nodes', { id: node.id, label: label.trim() })); }}>
      <div className="flex-1"><input aria-label="Name" value={label} onChange={(e) => setLabel(e.target.value)} className={controlClass()} /></div>
      <Button type="submit" size="sm" variant="secondary" disabled={!label.trim() || label === node.label}>Rename</Button>
    </form>
  );
}

/** Pick a project or service and add a link to it. */
function AddLink({ from, kind, graph, exclude, act, label }: { from: string; kind: 'calls' | 'served_by'; graph: Graph; exclude: string; act: Act; label: string }) {
  const api = useCoreApi();
  const [to, setTo] = useState('');
  const options = graph.services.filter((n) => n.id !== exclude);
  return (
    <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (to) void act(() => api.post('/graph/edges', { from, to, kind })); }}>
      <div className="flex-1">
        <select aria-label={label} value={to} onChange={(e) => setTo(e.target.value)} className={controlClass()}>
          <option value="">{label}…</option>
          {options.map((n) => <option key={n.id} value={n.id}>{n.label}{n.kind === 'external_service' ? ' (outside service)' : ''}</option>)}
        </select>
      </div>
      <Button type="submit" size="sm" variant="secondary" disabled={!to}>Link</Button>
    </form>
  );
}

type View = 'links' | 'used' | 'routes';

export function ProjectPanel({ projectId, node, graph, labelOf, act, onClose, onOpenCode }: { projectId: string; node: GraphNode; graph: Graph; labelOf: (id: string) => string; act: Act; onClose: () => void; onOpenCode: () => void }) {
  const api = useCoreApi();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [view, setView] = useState<View>('links');
  const [allRoutes, setAllRoutes] = useState(false);
  const [scanning, setScanning] = useState(false);
  useEffect(() => { void api.get(`/graph/projects/${encodeURIComponent(projectId)}`).then((d: Partial<Panel>) => setPanel({ projectId, scan: d.scan ?? null, frameworks: d.frameworks ?? [], exposes: d.exposes ?? [], calls: d.calls ?? [], calledBy: d.calledBy ?? [], contracts: d.contracts ?? [], keys: d.keys ?? [] })).catch(() => {}); }, [projectId]);
  const rescan = () => { setScanning(true); void act(() => api.post(`/graph/projects/${encodeURIComponent(projectId)}/rescan`, {})).finally(() => setScanning(false)); };
  const scan = panel?.scan;
  const index = graph.projects.find((p) => p.id === projectId)?.index;
  const routes = panel ? (allRoutes ? panel.exposes : panel.exposes.slice(0, 15)) : [];
  const unlinked = panel?.keys.filter((k) => !k.servedBy) ?? [];
  return (
    <section className={clsx(cardClass('md'), 'space-y-4')} aria-label={`Project ${node.label}`}>
      <PanelHead title={node.label} onClose={onClose}>
        <p className="mt-1 text-xs text-muted">
          {scan?.error ? <span className="text-warn">{scan.error}</span> : scan?.sha ? <>Read at {scan.sha.slice(0, 7)} · {ago(scan.scannedAt)}{scan.truncated ? ' · large repository, read in part' : ''}</> : 'Not read yet'}
        </p>
      </PanelHead>
      {panel && panel.frameworks.length > 0 && <div className="flex flex-wrap gap-1.5">{panel.frameworks.map((f) => <Badge key={f}>{f}</Badge>)}</div>}
      {index && index.files > 0 && (
        <div>
          <div className="flex items-baseline justify-between text-xs"><span className="font-medium">What agents can search</span><span className="text-muted">{index.withMeaning >= 1 ? 'Ready' : `Learning the code: ${Math.floor(index.withMeaning * 100)}%`}</span></div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2"><div className={clsx('h-full rounded-full', index.withMeaning >= 1 ? 'bg-ok' : 'bg-accent')} style={{ width: `${Math.max(2, index.withMeaning * 100)}%` }} /></div>
          <p className="mt-1.5 text-micro text-muted">{count(index.files, 'file')} · {count(index.pieces, 'piece')} of code · {count(index.commits, 'past change')}</p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={onOpenCode} disabled={!index?.files} icon={<LayoutGrid aria-hidden className="h-3.5 w-3.5" />}>Open its code</Button>
        <Button size="sm" variant="secondary" onClick={rescan} disabled={scanning}><RefreshCw aria-hidden className={clsx('w-3.5 h-3.5', scanning && 'animate-spin')} />{scanning ? 'Reading…' : 'Read again'}</Button>
      </div>

      <Tabs label="About this project" idBase="graph-project" value={view} onChange={setView} tabs={[
        { id: 'links', label: 'Links', count: panel ? panel.calls.length + panel.calledBy.length : undefined },
        { id: 'used', label: 'Used by others', count: panel?.contracts.length },
        { id: 'routes', label: 'Routes', count: panel?.exposes.length },
      ]} />
      <TabPanel id="links" idBase="graph-project" value={view} className="space-y-4">
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-muted">Calls</h3>
          {panel?.calls.length ? panel.calls.map((l) => <Neighbour key={l.to} link={l} name={labelOf(l.to)} act={act} />) : <p className="text-sm text-muted">Nothing found.</p>}
          <AddLink from={node.id} kind="calls" graph={graph} exclude={node.id} act={act} label="Add something it calls" />
        </div>
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-muted">Called by</h3>
          {panel?.calledBy.length ? panel.calledBy.map((l) => <Neighbour key={l.from} link={l} name={labelOf(l.from)} act={act} />) : <p className="text-sm text-muted">Nothing found.</p>}
        </div>
        {unlinked.length > 0 && (
          <details>
            <summary className="cursor-pointer text-xs font-semibold text-muted">{unlinked.length} {unlinked.length === 1 ? 'address' : 'addresses'} not linked yet</summary>
            <ul className="mt-2 space-y-3">{unlinked.map((k) => (
              <li key={k.id} className="space-y-1"><div className="font-mono text-xs break-all">{k.key}</div><AddLink from={k.id} kind="served_by" graph={graph} exclude={node.id} act={act} label="It points at" /></li>
            ))}</ul>
          </details>
        )}
        <Rename node={node} act={act} />
      </TabPanel>
      <TabPanel id="used" idBase="graph-project" value={view}>
        <p className="text-xs text-muted">Other projects call these routes. Agents are told before they change one.</p>
        {panel?.contracts.length ? (
          <ul className="mt-2 max-h-[26rem] divide-y divide-line/60 overflow-y-auto">{panel.contracts.map((c) => (
            <li key={c.route} className="py-2">
              <div className="break-all font-mono text-xs">{c.route}</div>
              <div className="mt-1 flex flex-wrap gap-1">{c.callers.map((x) => <Badge key={x.projectId} tone={x.sure ? 'accent' : 'warn'} title={x.files.join('\n')}>{labelOf(`project:${x.projectId}`)}</Badge>)}</div>
            </li>
          ))}</ul>
        ) : <p className="mt-2 text-sm text-muted">No other project is seen calling it.</p>}
      </TabPanel>
      <TabPanel id="routes" idBase="graph-project" value={view}>
        {routes.length ? <ul className="max-h-[26rem] space-y-0.5 overflow-y-auto font-mono text-xs">{routes.map((r) => <li key={r} className="break-all">{r}</li>)}</ul> : <p className="text-sm text-muted">No routes recognised.</p>}
        {panel && panel.exposes.length > 15 && <button type="button" className="mt-1 text-xs text-accent hover:underline" onClick={() => setAllRoutes((v) => !v)}>{allRoutes ? 'Show fewer' : `Show all ${panel.exposes.length}`}</button>}
      </TabPanel>
    </section>
  );
}

export function ServicePanel({ node, graph, labelOf, act, onClose }: { node: GraphNode; graph: Graph; labelOf: (id: string) => string; act: Act; onClose: () => void }) {
  const callers = graph.links.filter((l) => l.to === node.id);
  return (
    <section className={clsx(cardClass('md'), 'space-y-3')} aria-label={`Outside service ${node.label}`}>
      <PanelHead title={node.label} onClose={onClose}>
        <p className="mt-1 text-xs text-muted">Outside service{node.source === 'owner' ? ', added or named by you' : ', found by the scan'}</p>
      </PanelHead>
      <Rename node={node} act={act} />
      <div>
        <h3 className="text-xs font-semibold text-muted">Used by</h3>
        {callers.length ? (
          <ul className="mt-2 space-y-2">{callers.map((l) => <li key={l.from}><Neighbour link={l} name={labelOf(l.from)} act={act} /></li>)}</ul>
        ) : <p className="mt-1 text-sm text-muted">Nothing links to it yet.</p>}
      </div>
    </section>
  );
}
