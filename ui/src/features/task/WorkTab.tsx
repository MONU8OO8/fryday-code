/**
 * Rounds & checks: the team's work on the task, top to bottom. What you asked, what the
 * Understander took from it, the plan and which of its points are met, what the Builder
 * changed, and each review round with its checks and the Checker's verdict.
 */

import clsx from 'clsx';
import { Card } from '../../ui';
import TraceTable from '../../components/TraceTable';
import LessonsUsed from '../../components/LessonsUsed';
import { BriefCard, QuestionsCard } from './TaskIntake';
import { PlanCard, RoundCard, StageRow, type StageTone } from './parts';
import { parsePlan, short, taskNote } from './model';
import type { TaskRecordApi } from './useTaskRecord';

export default function WorkTab({ t }: { t: TaskRecordApi }) {
  const rec = t.rec!;
  const { task, rounds, brief, workspaces, attachments, questions } = rec;
  const plan = parsePlan(task);
  const note = taskNote(task);
  const lastVerdict = [...rounds].reverse().find((r) => r.verdict)?.verdict ?? null;
  const lastRound = rounds[rounds.length - 1];
  const stage: Record<'understand' | 'plan' | 'build' | 'check', StageTone> = {
    understand: brief ? 'done' : task.state === 'waiting_owner' ? 'waiting' : task.state === 'intake' ? 'working' : 'idle',
    plan: plan ? 'done' : task.state === 'planning' || task.state === 'workspace' ? 'working' : 'idle',
    build: task.state === 'coding' ? 'working' : rounds.length > 0 ? 'done' : 'idle',
    check: task.state === 'testing' || task.state === 'verifying' ? 'working'
      : !lastRound ? 'idle'
      : lastRound.outcome === 'passed' || lastRound.outcome === 'accepted' ? 'done'
      : lastRound.outcome === 'escalated' ? 'waiting'
      : 'working',
  };
  const points = lastRound?.verdict?.criteria ?? [];
  const open = points.filter((c) => !c.met).length;
  const version = rounds.map((r) => `${r.round}:${r.outcome ?? ''}:${r.verdict ? 1 : 0}:${r.verify ? 1 : 0}`).join(',');
  const checkLine = !lastRound ? "Runs the project's own checks, then reviews the change against the plan."
    : stage.check === 'working' && lastRound.outcome === null ? `Checking round ${lastRound.round}…`
    : lastRound.outcome === 'passed' ? `Passed on round ${lastRound.round}${points.length ? `: all ${points.length} points met` : ''}.`
    : lastRound.outcome === 'accepted' ? `You accepted it on round ${lastRound.round} with ${open} point${open === 1 ? '' : 's'} open.`
    : lastRound.outcome === 'escalated' ? `Still not passing after ${lastRound.round} rounds${open ? `: ${open} point${open === 1 ? '' : 's'} open` : ''}. Your call.`
    : `Sent round ${lastRound.round} back to the Builder${open ? `: ${open} point${open === 1 ? '' : 's'} open` : ''}.`;
  const live = workspaces.filter((w) => !w.removed);
  const changed = (live[0] ?? workspaces[0])?.files ?? [];

  return (
    <div className="space-y-3">
      {note && (
        <div role="status" className={clsx('rounded-card border p-3 text-sm', task.state === 'failed' ? 'border-danger/40 text-danger' : task.state === 'deployed' ? 'border-ok/40 text-ok' : 'border-warn/40 text-warn')}>{note}</div>
      )}
      <QuestionsCard questions={questions} busy={t.busy} onAnswer={(qid, a) => void t.answer(qid, a)} onSkip={() => void t.skipQuestions()} />
      <div>
        <StageRow actor="you" name="You asked" summary={short(task.description || task.title)} tone="done">
          <Card padding="sm" className="whitespace-pre-wrap p-4 text-sm leading-relaxed text-fg">{task.description || task.title}</Card>
        </StageRow>
        <StageRow actor="understander" name="Understander" tone={stage.understand} startOpen={stage.understand === 'waiting'}
          summary={brief ? short(brief.summary) : stage.understand === 'idle' ? 'Reads your words and the project.' : 'Reading your words and the project…'}>
          {brief ? <BriefCard brief={brief} attachments={attachments} /> : undefined}
        </StageRow>
        <StageRow actor="planner" name="Planner" tone={stage.plan}
          summary={plan && Array.isArray(plan.criteria) ? `A plan with ${plan.criteria.length} point${plan.criteria.length === 1 ? '' : 's'} to meet${lastVerdict ? `; ${lastVerdict.criteria.filter((c) => c.met).length} confirmed` : ''}.` : stage.plan === 'working' ? 'Writing the plan…' : 'Writes the plan and what must be true when it is done.'}>
          {plan && Array.isArray(plan.criteria) ? <PlanCard plan={plan} verdict={lastVerdict} /> : undefined}
        </StageRow>
        <StageRow actor="builder" name="Builder" tone={stage.build}
          summary={changed.length > 0 ? `Changed ${changed.length} file${changed.length === 1 ? '' : 's'} in ${rounds.length || 1} go${(rounds.length || 1) === 1 ? '' : 'es'}.` : stage.build === 'working' ? 'Writing the change…' : 'Writes the change in its own copy of the project.'}>
          {changed.length > 0 ? (
            <Card padding="sm" className="p-4 text-sm">
              <p className="mb-2 text-xs text-muted">Your own copy of the project is not touched until you approve.</p>
              <ul className="space-y-1">
                {changed.map((f) => (
                  <li key={f.path} className="flex gap-2">
                    <span className={clsx('w-16 flex-shrink-0 text-xs', f.status.startsWith('A') ? 'text-ok' : f.status.startsWith('D') ? 'text-danger' : 'text-warn')}>
                      {f.status.startsWith('A') ? 'added' : f.status.startsWith('D') ? 'removed' : 'changed'}
                    </span>
                    <code className="break-all font-mono text-xs text-fg">{f.path}</code>
                  </li>
                ))}
              </ul>
            </Card>
          ) : undefined}
        </StageRow>
        <StageRow actor="checker" name="Checker" tone={stage.check} startOpen={stage.check === 'waiting' || stage.check === 'working'} summary={checkLine} last>
          {rounds.length > 0 ? (
            <div className="space-y-2">
              <RoundCard round={rounds[rounds.length - 1]!} taskId={task.id} />
              <TraceTable taskId={task.id} version={version} />
              <LessonsUsed taskId={task.id} version={version} />
              {rounds.length > 1 && (
                <details>
                  <summary className="cursor-pointer rounded text-sm text-accent">Earlier rounds ({rounds.length - 1})</summary>
                  <div className="mt-2 space-y-2">{rounds.slice(0, -1).reverse().map((r) => <RoundCard key={r.round} round={r} taskId={task.id} />)}</div>
                </details>
              )}
            </div>
          ) : undefined}
        </StageRow>
      </div>
    </div>
  );
}
