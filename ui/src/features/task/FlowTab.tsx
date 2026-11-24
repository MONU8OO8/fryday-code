/**
 * Flow: who has the task now, every hand-off and send-back so far, and what each agent used.
 * Pick an agent to see its runs. Below: the task's own copy of the project (branch, files),
 * and the raw thread for engineers.
 */

import { useState } from 'react';
import clsx from 'clsx';
import { GitBranch, Trash2 } from 'lucide-react';
import AgentFlow, { type FlowNodeId } from '../../components/AgentFlow';
import AgentCrew from '../../components/AgentCrew';
import { useNow } from '../../components/Meters';
import { useRunActivity, toolLabel } from '../../hooks/useRunActivity';
import { fmtDuration, look, modelName } from '../../agents';
import { Alert, Badge, Button, Section } from '../../ui';
import { ThreadCard } from './TaskIntake';
import type { TaskRecordApi } from './useTaskRecord';

export default function FlowTab({ t }: { t: TaskRecordApi }) {
  const { task, flow, runs, workspaces, thread } = t.rec!;
  const [picked, setPicked] = useState<FlowNodeId | null>(null);
  const focus = picked ?? flow?.current?.node ?? null;
  const liveRunId = flow?.current ? flow.nodes.find((n) => n.id === flow.current!.node)?.liveRunId ?? null : null;
  const steps = useRunActivity(liveRunId, true);
  const now = useNow(Boolean(flow?.current));
  const last = steps.length ? steps[steps.length - 1]! : null;
  const liveText = !last ? (liveRunId ? 'starting…' : null)
    : last.tools.length ? last.tools.map((x, i) => [toolLabel(x), last.toolInputs[i]].filter(Boolean).join(' · ')).join('  ')
    : last.text.split('\n')[0]!.slice(0, 120);
  const live = workspaces.filter((w) => !w.removed);
  const stopped = (flow?.nodes ?? []).filter((n) => n.state === 'failed' && n.last?.error);

  return (
    <div className="space-y-3">
      {stopped.map((n) => (
        <Alert key={n.id} tone="danger" title={`The ${look(n.id).name} stopped`}>
          {n.last!.error}{n.last!.model ? <span className="text-muted"> · {modelName(n.last!.model)}{n.last!.engine !== 'claude' ? ` on ${n.last!.engine}` : ''}</span> : null}
        </Alert>
      ))}
      {flow && (
        <Section title="Hand-offs" card
          actions={<span className="text-xs text-muted">{flow.current
            ? `${flow.current.node === 'owner' ? 'Waiting for you' : `With the ${flow.nodes.find((n) => n.id === flow.current!.node)?.label}`} for ${fmtDuration(now - flow.current.since)}`
            : task.state.replace('_', ' ')}</span>}>
          <div className="-mx-1 overflow-x-auto px-1"><AgentFlow flow={flow} selected={focus} onSelect={setPicked} liveText={liveText} /></div>
          <AgentCrew flow={flow} runs={runs} selected={focus} onSelect={setPicked} />
        </Section>
      )}
      {workspaces.length > 0 && (
        <Section title="Workspace" card
          actions={live.length > 0 && <Button size="sm" variant="danger" onClick={() => void t.discard()} disabled={t.busy} icon={<Trash2 aria-hidden className="h-3.5 w-3.5" />}>Discard</Button>}>
          <div className="space-y-4 text-sm">
            {workspaces.map((w) => (
              <div key={w.repoId} className={clsx('space-y-1', w.removed && 'opacity-60')}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <GitBranch aria-hidden className="h-3.5 w-3.5 text-muted" />
                  <span className="font-semibold text-accent">{w.repoId}</span>
                  <code className="break-all font-mono text-xs text-fg">{w.branch}</code>
                  <span className="text-xs text-muted">from <code className="font-mono">{w.baseRef}</code> @ <code className="font-mono">{w.baseSha.slice(0, 8)}</code></span>
                  {w.headSha && <span className="text-xs text-muted">head <code className="font-mono">{w.headSha.slice(0, 8)}</code></span>}
                  {w.removed && <Badge tone="bad">Discarded</Badge>}
                </div>
                {w.targetBranch && (
                  <div className={clsx('text-xs', w.targetOwned ? 'text-ok' : 'text-warn')}>
                    Continues <code className="font-mono">{w.targetBranch}</code>: {w.targetOwned ? 'your own branch, so work can be pushed back to it when you approve' : 'it has commits by other people, so it is never pushed to and the work goes back as a pull request'}
                    {w.pushedRef && <span className="text-fg"> · pushed to <code className="font-mono">{w.pushedRef}</code> @ <code className="font-mono">{(w.pushedSha ?? '').slice(0, 8)}</code></span>}
                  </div>
                )}
                {w.files.length > 0 && (
                  <div className="pt-1">
                    <div className="mb-0.5 text-xs text-muted">{w.files.length} file{w.files.length === 1 ? '' : 's'} changed</div>
                    {w.files.map((f) => (
                      <div key={f.path} className="flex gap-2 font-mono text-xs">
                        <span className={clsx('w-4', f.status.startsWith('A') ? 'text-ok' : f.status.startsWith('D') ? 'text-danger' : 'text-warn')}>{f.status[0]}</span>
                        <span className="break-all text-fg">{f.path}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </Section>
      )}
      <details className="rounded-card border border-line bg-surface">
        <summary className="cursor-pointer rounded-card px-4 py-3 text-sm font-semibold text-fg">The raw thread</summary>
        <div className="px-4 pb-4"><ThreadCard messages={thread} busy={t.busy} onSay={(body) => void t.say(body)} /></div>
      </details>
    </div>
  );
}
