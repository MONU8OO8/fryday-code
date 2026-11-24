/**
 * Chat: the team's conversation about the task, what is happening now or what waits for you,
 * and a reply box. While a question is open the box answers it; when the task stopped at the
 * round limit it becomes the decision: try again, or accept it as it is.
 */

import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { RotateCw, Send } from 'lucide-react';
import { coreApi } from '../../hooks/useSse';
import type { TaskStory } from '../../storyTypes';
import { ACTORS } from '../../plain';
import { look } from '../../agents';
import TeamChat from '../../components/TeamChat';
import { Avatar, Button, controlClass } from '../../ui';

export default function TaskChat({ story, busy, act }: { story: TaskStory; busy: boolean; act: (work: () => Promise<unknown>, success?: string) => Promise<boolean> }) {
  const [reply, setReply] = useState('');
  const id = story.task.id;
  const enc = encodeURIComponent(id);
  const asked = story.items.map((i) => i.action).filter((a): a is Extract<NonNullable<typeof a>, { kind: 'answer' }> => a?.kind === 'answer');
  const openQuestion = asked[asked.length - 1] ?? null;
  const { journey, now, askAgain, task } = story;
  const choices = story.choices?.tryAgain ? story.choices : null;
  const finished = !choices && !story.canSendBack && (journey.finished !== null || task.state === 'deployed' || task.state === 'failed' || story.discarded === true);
  const pendingApproval = story.items.some((i) => i.action?.kind === 'approve');
  const yourTurn = now ? null
    : openQuestion ? 'answer the question below. Tap an answer or type your own.'
    : pendingApproval ? 'press Approve or Not yet on the card below. Nothing is pushed until you approve.'
    : choices ? 'the team could not finish on its own. Decide how to go on below.'
    : null;

  const send = (e: FormEvent) => {
    e.preventDefault();
    const body = reply.trim();
    if (!body) return;
    void act(async () => {
      if (openQuestion?.freeText) await coreApi.post(`/tasks/${enc}/questions/${encodeURIComponent(openQuestion.questionId)}/answer`, { answer: body });
      else await coreApi.post(`/tasks/${enc}/messages`, { body });
      setReply('');
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {now && (
        <div className="mb-3 flex items-center gap-2.5 rounded-card border border-accent/20 bg-accent/[0.07] px-3 py-2 text-sm">
          <Avatar actor={now.actor} size="sm" />
          <span className="min-w-0"><b className="font-semibold">Right now:</b> {ACTORS[now.actor].name}: {now.text}.</span>
          <span className="typing ml-auto flex-shrink-0"><span /><span /><span /></span>
        </div>
      )}
      {yourTurn && (
        <div role="status" className="mb-3 flex items-center gap-2.5 rounded-card border border-warn/40 bg-warn/10 px-3 py-2 text-sm">
          <Avatar actor="you" size="sm" />
          <span className="min-w-0"><b className="font-semibold">Your turn:</b> {yourTurn}</span>
        </div>
      )}
      <TeamChat key={id} taskId={id} items={story.items} now={now} busy={busy} answeredBelow={openQuestion?.freeText ? openQuestion.questionId : null}
        onAnswer={(qid, answer) => void act(() => coreApi.post(`/tasks/${enc}/questions/${encodeURIComponent(qid)}/answer`, { answer }))}
        onDecide={(aid, decision) => void act(() => coreApi.post(`/approvals/${encodeURIComponent(aid)}/resolve`, { decision }), decision === 'approved' ? 'Approved' : 'Declined')}
        onStartTask={(mid) => void act(() => coreApi.post(`/tasks/${enc}/proposals/${mid}/start`, {}), 'Task started')} />
      {story.stalled && !now && (
        <div role="status" className="mt-3 flex flex-wrap items-center gap-3 rounded-card border border-danger/30 bg-danger/[0.06] px-3.5 py-2.5 text-sm">
          <span className="min-w-0 flex-1">
            {story.stalled.role === 'checks'
              ? `The checks of round ${story.stalled.round} could not run. Fix what stopped them (the reason is in Rounds & checks), then run them again.`
              : `The ${look(story.stalled.role).name} stopped before it finished. Its work so far is kept; it can start again from there.`}
          </span>
          <Button size="sm" disabled={busy} icon={<RotateCw aria-hidden className="h-3.5 w-3.5" />}
            onClick={() => void act(() => coreApi.post(`/tasks/${enc}/retry-stage`, {}), story.stalled!.role === 'checks' ? 'Running the checks again' : 'Started again')}>
            {story.stalled.role === 'checks' ? 'Run the checks again' : `Try the ${look(story.stalled.role).name} again`}
          </Button>
        </div>
      )}
      {askAgain && !now && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-card border border-warn/40 bg-warn/10 px-3.5 py-2.5 text-sm">
          <span className="min-w-0 flex-1">{askAgain === 'release' ? 'The change is ready. Ask me again when you want it put on staging.' : 'The staging server is not running this change yet.'}</span>
          <Button size="sm" disabled={busy} onClick={() => void act(() => coreApi.post(`/tasks/${enc}/${askAgain === 'release' ? 'approval' : 'deploy'}`, {}))}>
            {askAgain === 'release' ? 'Ask me again' : 'Deploy to staging'}
          </Button>
        </div>
      )}
      {choices ? (
        <form onSubmit={(e) => { e.preventDefault(); void act(async () => { await coreApi.post(`/tasks/${enc}/try-again`, { note: reply.trim() }); setReply(''); }, 'One more round started'); }}
          className="mt-3 flex-shrink-0 rounded-card border border-warn/40 bg-warn/10 px-3 py-2.5 text-sm">
          {choices.why && <p className="mb-2 text-fg">{choices.why}</p>}
          <div className="flex gap-2">
            <input value={reply} onChange={(e) => setReply(e.target.value)} aria-label="What the team should do differently"
              placeholder="Optional: what to do differently" className={clsx(controlClass(), 'min-w-0 flex-1')} />
            <Button type="submit" disabled={busy}>Try again</Button>
          </div>
          {choices.accept && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <Button variant="success" size="sm" disabled={busy} onClick={() => void act(() => coreApi.post(`/tasks/${enc}/accept`, {}), 'Accepted')}>Accept it as it is</Button>
              <span className="text-xs text-muted">You still approve before anything is pushed.</span>
            </div>
          )}
        </form>
      ) : finished ? (
        <p className="mt-4 border-t border-line pt-3 text-sm text-muted">
          {story.discarded ? <>This task's work was discarded. <Link to="/tasks/new" className="text-accent underline">Start a new task</Link> to try again.</> : 'This task is finished.'}
        </p>
      ) : (
        <form onSubmit={send} className="sticky bottom-0 mt-3 flex-shrink-0 border-t border-line bg-surface/95 pt-3 backdrop-blur">
          <div className="flex gap-2">
            <input value={reply} onChange={(e) => setReply(e.target.value)}
              placeholder={openQuestion?.freeText ? 'Type your answer…' : 'Ask the team anything, or tell them what to change…'}
              aria-label={openQuestion?.freeText ? 'Your answer' : 'Message to the team'} className={clsx(controlClass(), 'min-w-0 flex-1')} />
            <Button type="submit" disabled={busy || !reply.trim()} icon={<Send aria-hidden className="h-4 w-4" />}>{openQuestion?.freeText ? 'Answer' : 'Send'}</Button>
          </div>
          {!openQuestion && <p className="mt-1.5 text-xs text-muted">FryDay reads it and answers here. If you ask for a change, it sends the work back to the Builder{story.canSendBack ? '' : ' once nothing else is running'}.</p>}
        </form>
      )}
    </div>
  );
}
