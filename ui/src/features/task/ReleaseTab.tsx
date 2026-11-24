/**
 * Release: the owner's yes for anything that leaves this computer (a push, a merge into
 * staging, a deploy), what happened to it, and the way back (revert). Nothing is pushed
 * without a yes here or in the chat.
 */

import clsx from 'clsx';
import { CheckCircle, Rocket, Undo2, XCircle } from 'lucide-react';
import { Badge, Button, Card, EmptyState } from '../../ui';
import DeployCard from './DeployCard';
import { RELEASE_STYLE, payloadOf } from './model';
import type { TaskRecordApi } from './useTaskRecord';

export default function ReleaseTab({ t }: { t: TaskRecordApi }) {
  const { task, approval, release, deploy, rounds, workspaces } = t.rec!;
  const pending = approval?.state === 'pending' ? approval : null;
  const p = payloadOf(pending);
  const lastPassed = rounds.length > 0 && rounds[rounds.length - 1]!.outcome === 'passed';
  const canAskAgain = !pending && lastPassed && workspaces.some((w) => !w.removed) && (!release || release.state === 'stopped' || release.state === 'reverted')
    && ['awaiting_approval', 'needs_owner'].includes(task.state);
  const label = pending?.action === 'push_branch' ? 'Push' : pending && (pending.action === 'deploy_stg' || pending.action === 'deploy_input') ? 'Deploy' : pending && pending.action !== 'release_stg' ? 'Your decision' : 'Release';

  if (!pending && !release && !deploy && !canAskAgain) {
    return <EmptyState icon={<Rocket className="h-5 w-5" />} title="Nothing to release yet" text="When the team is done and the checks pass, you are asked here (and in the chat) before anything is pushed." />;
  }
  return (
    <div className="space-y-3">
      {(pending || release || canAskAgain) && (
        <Card padding="sm" className={clsx('p-4', pending && 'border-warn/60 ring-4 ring-warn/10')}>
          <div className="mb-2 flex items-center gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-fg"><Rocket aria-hidden className="h-4 w-4 text-accent" />{label}</h3>
            {release && <Badge tone={RELEASE_STYLE[release.state].tone} dot={release.state === 'running'}>{RELEASE_STYLE[release.state].label}</Badge>}
          </div>
          {pending && (
            <div>
              <p className="mb-1 text-sm text-fg">{p.summary ?? 'Release this task'}</p>
              {Array.isArray(p.pushes) && (
                <ul className="mb-2 space-y-0.5 font-mono text-xs text-fg">
                  {(p.pushes as string[]).map((x) => <li key={x}><span className="text-warn">pushes</span> {x}</li>)}
                  {((p.notPushed ?? []) as string[]).map((x) => <li key={x} className="text-muted">{x}</li>)}
                </ul>
              )}
              {Array.isArray(p.effects) && <ul className="mb-2 space-y-0.5 text-sm text-fg">{(p.effects as string[]).map((e) => <li key={e}><span className="text-warn">·</span> {e}</li>)}</ul>}
              {pending.action === 'release_stg' && (
                <p className="mb-3 text-xs text-muted">
                  Commit <code className="font-mono">{(pending.commit_sha ?? '').slice(0, 8)}</code> · {p.filesChanged ?? 0} file{p.filesChanged === 1 ? '' : 's'} · {p.rounds ?? 0} review round{p.rounds === 1 ? '' : 's'}{p.verified ? ` · ${p.verified}` : ''}
                  {p.flaggedForAttention > 0 && <span className="text-warn"> · {p.flaggedForAttention} flagged for your attention</span>}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button variant="success" onClick={() => void t.resolve('approved')} disabled={t.busy} icon={<CheckCircle aria-hidden className="h-4 w-4" />}>
                  {pending.action === 'release_stg' ? 'Approve and merge' : pending.action === 'push_branch' ? 'Approve and push' : pending.action === 'deploy_stg' ? 'Approve and deploy' : pending.action === 'deploy_input' ? `Answer "${String(p.summary ?? '').match(/Answer "([^"]+)"/)?.[1] ?? 'Proceed'}"` : 'Yes, continue'}
                </Button>
                <Button variant="secondary" onClick={() => void t.resolve('rejected')} disabled={t.busy} icon={<XCircle aria-hidden className="h-4 w-4" />}>
                  {['release_stg', 'push_branch', 'deploy_stg', 'deploy_input'].includes(pending.action) ? 'Decline' : 'No, stop here'}
                </Button>
              </div>
            </div>
          )}
          {release && (release.merge_sha || release.revert_sha) && (
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs text-muted">
              <span>{release.stg_branch}</span>
              {release.strategy && <span>{release.strategy === 'twin' ? `twin ${release.twin_branch}` : 'merge'}</span>}
              {release.stg_before_sha && release.merge_sha && <span>{release.stg_before_sha.slice(0, 8)} → <span className="text-fg">{release.merge_sha.slice(0, 8)}</span></span>}
              {(release.attempts ?? 1) > 1 && <span>{release.attempts} tries</span>}
              {release.revert_sha && <span className="text-warn">reverted by {release.revert_sha.slice(0, 8)}</span>}
            </div>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {release?.state === 'pushed' && release.merge_sha && <Button size="sm" variant="secondary" onClick={() => void t.revert()} disabled={t.busy} icon={<Undo2 aria-hidden className="h-3.5 w-3.5" />}>Revert on {release.stg_branch}</Button>}
            {canAskAgain && <Button size="sm" variant="secondary" onClick={() => void t.askAgain()} disabled={t.busy} icon={<Rocket aria-hidden className="h-3.5 w-3.5" />}>Ask me again to release</Button>}
          </div>
        </Card>
      )}
      {deploy && <DeployCard deploy={deploy} busy={t.busy} canAskAgain={!pending && release?.state === 'pushed' && ['failed', 'stopped'].includes(deploy.state)} onAskAgain={() => void t.deployAgain()} />}
      {!deploy && !pending && release?.state === 'pushed' && task.state === 'needs_owner' && (
        <Button size="sm" variant="secondary" onClick={() => void t.deployAgain()} disabled={t.busy} icon={<Rocket aria-hidden className="h-3.5 w-3.5" />}>Deploy {release.stg_branch} with Jenkins</Button>
      )}
    </div>
  );
}
