/**
 * The parts the task's tabs are built from: a stage of the team's work (StageRow), the plan with
 * which criteria are met (PlanCard), and one review round with its checks, verdict and the
 * testers' report (RoundCard).
 */

import { useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { ChevronDown } from 'lucide-react';
import { Avatar, Badge, Card, Section, type BadgeTone } from '../../ui';
import type { Actor } from '../../storyTypes';
import VerifyCard from './VerifyCard';
import { CHECK_STYLE, OUTCOME_STYLE, type Plan, type Round, type Verdict } from './model';

const SUB = 'mb-1 text-xs font-semibold text-muted';

export type StageTone = 'done' | 'working' | 'waiting' | 'problem' | 'idle';
const STAGE_CHIP: Record<StageTone, { label: string; tone: BadgeTone }> = {
  done: { label: 'Done', tone: 'ok' },
  working: { label: 'Working', tone: 'accent' },
  waiting: { label: 'Needs you', tone: 'warn' },
  problem: { label: 'Problem', tone: 'bad' },
  idle: { label: 'Not yet', tone: 'neutral' },
};

/**
 * One member of the team on the task's timeline: who, how far they got, and one line of what
 * they did. Everything else about their part is inside, shown only when the row is opened.
 */
export function StageRow({ actor, name, summary, tone, startOpen = false, last = false, children }: {
  actor: Actor; name: string; summary: string; tone: StageTone; startOpen?: boolean; last?: boolean; children?: ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  const chip = STAGE_CHIP[tone];
  return (
    <div className="relative flex gap-3">
      {!last && <span aria-hidden className={clsx('absolute bottom-0 left-[17px] top-10 w-0.5 rounded', tone === 'idle' ? 'bg-line' : tone === 'problem' ? 'bg-danger/40' : 'bg-accent/40')} />}
      <div className={clsx('relative z-10 mt-1.5 flex-shrink-0', tone === 'idle' && 'opacity-40')}><Avatar actor={actor} /></div>
      <div className="mb-3 min-w-0 flex-1">
        <button type="button" aria-expanded={open} disabled={!children} onClick={() => setOpen((o) => !o)}
          className={clsx('flex w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
            open ? 'border-accent/40 bg-accent/[0.06]' : 'border-line hover:border-accent/30',
            tone === 'waiting' && !open && 'border-warn/50', tone === 'problem' && !open && 'border-danger/40')}>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-fg">{name}</span>
            <span className={clsx('block text-sm text-muted', !open && 'truncate')}>{summary}</span>
          </span>
          <Badge tone={chip.tone} className={tone === 'working' ? 'animate-pulse motion-reduce:animate-none' : undefined}>{chip.label}</Badge>
          {children && <ChevronDown aria-hidden className={clsx('h-4 w-4 flex-shrink-0 text-muted transition-transform', open && 'rotate-180')} />}
        </button>
        {open && children && <div className="mt-2">{children}</div>}
      </div>
    </div>
  );
}



export function PlanCard({ plan, verdict }: { plan: Plan; verdict: Verdict | null }) {
  // The tester answers the criteria in order; fall back to matching by text if the counts differ.
  const sameCount = verdict?.criteria.length === plan.criteria.length;
  const met = (criterion: string, index: number) =>
    sameCount ? verdict?.criteria[index] : verdict?.criteria.find((c) => c.criterion === criterion);
  return (
    <Section title="Plan" card className="mb-3">
      <p className="mb-2 text-sm text-fg">{plan.summary}</p>
      <p className="mb-4 text-sm text-muted">{plan.approach}</p>

      {plan.flow.length > 0 && (
        <div className="mb-4">
          <h3 className={SUB}>How it flows</h3>
          <ol className="flex flex-col gap-1.5">
            {plan.flow.map((f, i) => (
              <li key={i} className="flex items-baseline gap-2 text-sm">
                <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full border border-accent/50 text-xs text-accent">{i + 1}</span>
                <span><span className="font-mono text-xs text-accent">{f.step}</span> <span className="text-fg">{f.detail}</span></span>
              </li>
            ))}
          </ol>
        </div>
      )}

      <h3 className={SUB}>Acceptance criteria</h3>
      <ul className="mb-4 space-y-1.5">
        {plan.criteria.map((c, i) => {
          const result = met(c, i);
          return (
            <li key={c} className="flex gap-2 text-sm">
              <span aria-hidden className={clsx('flex-shrink-0', result === undefined ? 'text-muted' : result.met ? 'text-ok' : 'text-danger')}>
                {result === undefined ? '○' : result.met ? '✓' : '✗'}
              </span>
              <span>
                <span className="text-fg">{c}</span>
                <span className="sr-only">{result === undefined ? ' (not checked yet)' : result.met ? ' (met)' : ' (not met)'}</span>
                {result && <span className="block text-xs text-muted">{result.evidence}</span>}
              </span>
            </li>
          );
        })}
      </ul>

      <div className="grid gap-4 text-sm sm:grid-cols-2">
        {plan.files.length > 0 && (
          <div><h3 className={SUB}>Files</h3>{plan.files.map((f) => <div key={f} className="break-all font-mono text-xs text-fg">{f}</div>)}</div>
        )}
        {plan.testPlan.length > 0 && (
          <div><h3 className={SUB}>Test plan</h3>{plan.testPlan.map((t) => <div key={t} className="text-fg">{t}</div>)}</div>
        )}
      </div>
      {plan.risks.length > 0 && (
        <div className="mt-4 text-sm"><h3 className="mb-1 text-xs font-semibold text-warn">Risks</h3>{plan.risks.map((r) => <div key={r} className="text-fg">{r}</div>)}</div>
      )}
      {plan.questions.length > 0 && (
        <div className="mt-4 rounded-xl border border-warn/40 p-3 text-sm">
          <h3 className="mb-1 text-xs font-semibold text-warn">Questions for you</h3>
          {plan.questions.map((q) => <div key={q} className="text-fg">{q}</div>)}
        </div>
      )}
    </Section>
  );
}

export function RoundCard({ round, taskId }: { round: Round; taskId: string }) {
  const outcome = round.outcome ? OUTCOME_STYLE[round.outcome] : null;
  return (
    <Card padding="sm" className="p-4 text-sm">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="font-semibold text-fg">Round {round.round}</h3>
        {outcome
          ? <Badge tone={outcome.tone}>{outcome.label}</Badge>
          : <Badge tone="accent" className="animate-pulse motion-reduce:animate-none">In review</Badge>}
      </div>

      {round.checks.length === 0 && <p className="mb-1 text-muted">No checks are configured for this project.</p>}
      {round.checks.map((c) => (
        <details key={c.name} className="mb-1.5">
          <summary className="cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60">
            <span className={clsx('mr-3 inline-block min-w-[11rem] font-medium', CHECK_STYLE[c.status].cls)}>{c.name}: {CHECK_STYLE[c.status].label}</span>
            <span className="font-mono text-xs text-muted">{c.cmd} · {(c.durationMs / 1000).toFixed(1)}s</span>
          </summary>
          {c.status === 'preexisting' && (
            <div className="mt-1 text-warn">
              {c.comparedBy === 'failures'
                ? `Same ${c.failures?.length ?? 0} failure${c.failures?.length === 1 ? '' : 's'} as before this task; none are new.`
                : 'Already failing before this task. New failures could not be told apart from old ones, so this check cannot catch a regression.'}
            </div>
          )}
          {c.status === 'failed' && (c.newFailures?.length ?? 0) > 0 && (
            <div className="mt-1 text-danger">
              New with this task: {c.newFailures!.slice(0, 20).map((f) => <div key={f} className="break-words">· {f}</div>)}
            </div>
          )}
          <pre className="mt-1 max-h-64 overflow-x-auto whitespace-pre-wrap rounded-lg border border-line bg-canvas p-2 font-mono text-xs text-muted">{c.output.trim() || '(no output)'}</pre>
        </details>
      ))}

      {round.flags.map((f, i) => (
        <div key={i} className={clsx('mt-1', f.severity === 'blocking' ? 'text-danger' : 'text-warn')}>
          {f.severity === 'blocking' ? 'Not allowed' : 'For your attention'} · <span className="break-all font-mono text-xs">{f.path}</span> · {f.detail}
        </div>
      ))}

      {round.verdict && (
        <div className="mt-3 border-t border-line pt-3">
          <div className="mb-1">
            <span className="text-muted">Checker: </span>
            <span className={clsx('font-semibold', round.verdict.verdict === 'pass' ? 'text-ok' : 'text-danger')}>{round.verdict.verdict === 'pass' ? 'pass' : 'fail'}</span>
            <span className="text-fg"> · {round.verdict.summary}</span>
          </div>
          {round.verdict.issues.map((issue, i) => (
            <div key={i} className={clsx(issue.severity === 'blocking' ? 'text-danger' : 'text-muted')}>
              [{issue.severity}] {issue.file && <span className="font-mono text-xs">{issue.file}: </span>}{issue.description}
            </div>
          ))}
        </div>
      )}
      {round.verify && <VerifyCard taskId={taskId} round={round.round} verify={round.verify} />}
    </Card>
  );
}
