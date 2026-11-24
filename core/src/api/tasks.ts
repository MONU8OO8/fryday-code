/**
 * Task CRUD API
 * POST   /api/tasks          — create a task; with repoId, start the pipeline in that repo
 * GET    /api/tasks          — list tasks (paginated)
 * GET    /api/tasks/:id      — task detail + plan + runs + usage
 * GET    /api/tasks/overview — open tasks and a page of finished ones (?cursor&limit&project&origin&priority&q)
 * GET    /api/tasks/:id/runs — the task's agent runs: role, round, state, model, error, tokens
 * GET    /api/tasks/:id/evidence — the screenshots core kept, by round
 * PATCH  /api/tasks/:id      — change the title or description (the state moves only through the task's actions)
 * DELETE /api/tasks/:id      — close a task: agents stopped, the task failed through the state machine
 * POST   /api/tasks/:id/start     — start the task ({ repoId?, branch? }); without a project the Analyst works it out
 * DELETE /api/tasks/:id/workspace — discard the task's worktree and branch
 * POST   /api/tasks/:id/attachments            — attach a document (raw body, file name in x-file-name)
 * POST   /api/tasks/:id/messages               — say something on the task's thread ({ body })
 * POST   /api/tasks/:id/questions/:qid/answer  — answer a question ({ answer })
 * POST   /api/tasks/:id/questions/skip         — go on without answering the open questions
 * PATCH  /api/tasks/:id/board                   — priority, auto-start, board position
 * POST   /api/tasks/:id/dependencies            — wait for another task ({ dependsOn, gate })
 * DELETE /api/tasks/:id/dependencies/:dep       — stop waiting for it
 * POST   /api/tasks/board/order                 — put the backlog in this order ({ ids })
 */

import express, { Router } from 'express';
import { z } from 'zod';
import { getDb, nowMs } from '../db/db.js';
import { countedTokens, getTaskUsage, usageIn, usageOfTaskRuns } from '../runner/usage.js';
import { sseEmit } from './events.js';
import { killRun } from '../runner/supervisor.js';
import fs from 'fs';
import path from 'path';
import { startTask, stopTaskWork, StartError } from '../pipeline/pipeline.js';
import { getWorkspaces, discardWorkspaces } from '../pipeline/workspaces.js';
import { getRounds } from '../pipeline/rounds.js';
import { taskFlow } from '../pipeline/flow.js';
import { latestDeploy } from '../deploy/deployFlow.js';
import { deployForOwner } from '../deploy/ownerDeploy.js';
import { evidenceDir, isVerifying } from '../pipeline/verifyFlow.js';
import { ApprovalError, latestApproval, publicApproval, requestReleaseApproval } from '../pipeline/approvals.js';
import { ReleaseError, latestRelease, revertTaskRelease } from '../pipeline/releaseFlow.js';
import { setTaskNote, setTaskState, getTask, createTask } from '../pipeline/taskState.js';
import { ownerAnswered, stoppedChoices, tryAgainAfterStop, acceptAsItIs, StoppedError, stopTask, sendBackToBuilder, retryStalledStage } from '../pipeline/pipeline.js';
import { getConfig } from '../config.js';
import { AttachmentError, MAX_ATTACHMENT_BYTES, listAttachments, saveAttachment } from '../pipeline/attachments.js';
import { QuestionError, answerQuestion, listQuestions, skipOpenQuestions } from '../pipeline/questions.js';
import { addMessage, listMessages } from '../pipeline/thread.js';
import { parseBrief } from '../pipeline/brief.js';
import { taskStory, overviewPage } from '../pipeline/story.js';
import { traceability } from '../pipeline/traceability.js';
import { askLead, markNotesHandled, startProposal, LeadError } from '../pipeline/lead.js';
import { PRIORITIES } from '../pipeline/taskState.js';
import { addDependency, removeDependency, reorderBacklog, unmetDependencies, updateBoardFields, LinkError } from '../pipeline/taskLinks.js';
import { splitIntoSubtasks, validSplit } from '../pipeline/initiative.js';
import { kickScheduler } from '../pipeline/scheduler.js';
import { listRepos } from '../registry/registry.js';
import { fail, invalid, ownerAtUi } from './respond.js';
import type { TaskState } from '../pipeline/stateMachine.js';

export const tasksRouter = Router();

const CreateTaskBody = z.object({
  title: z.string().min(1).max(200),
  description: z.string().min(1),
  /** The project. Without one, the Analyst works out which project the task is for. */
  repoId: z.string().min(1).optional(),
  /** An existing remote branch to continue on (needs repoId). */
  branch: z.string().min(1).max(200).optional(),
  /** False to create the task without starting it, so documents can be attached first. */
  start: z.boolean().optional(),
  priority: z.enum(PRIORITIES).optional(),
  /** Leave it to the scheduler: it starts when a slot is free and what it waits for is done. */
  autoStart: z.boolean().optional(),
  /** Tasks this one waits for. */
  dependsOn: z.array(z.object({ id: z.string().min(1), gate: z.enum(['start', 'release', 'link']) })).max(20).optional(),
  /** Work in several projects: one sub-task each, made at once (an initiative). */
  parts: z.array(z.object({
    repoId: z.string().min(1),
    title: z.string().min(1).max(200),
    description: z.string().max(20_000).optional(),
    /** Positions of earlier parts this one waits for. */
    dependsOn: z.array(z.number().int().min(0)).max(6).optional(),
    gate: z.enum(['start', 'release']).optional(),
  })).min(2).max(6).optional(),
});

const BoardBody = z.object({
  priority: z.enum(PRIORITIES).optional(),
  autoStart: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
});
const DependencyBody = z.object({ dependsOn: z.string().min(1), gate: z.enum(['start', 'release', 'link']) });
const OrderBody = z.object({ ids: z.array(z.string().min(1)).max(500) });

function linkFailed(res: express.Response, err: unknown): void {
  if (!(err instanceof LinkError)) throw err;
  res.status(err.status).json({ error: err.message });
}

const StartBody = z.object({ repoId: z.string().min(1).optional(), branch: z.string().min(1).max(200).optional() });
const NoteBody = z.object({ note: z.string().max(20_000).optional() });
const MessageBody = z.object({ body: z.string().trim().min(1, 'The message is empty').max(20_000), lead: z.boolean().optional() });
const AnswerBody = z.object({ answer: z.string().max(20_000) });
const DeployBody = z.object({ job: z.string().trim().max(200).optional() });
const TASK_STATES = ['queued', 'intake', 'waiting_owner', 'planning', 'workspace', 'coding', 'testing', 'verifying', 'awaiting_approval', 'releasing', 'deploying', 'deployed', 'failed', 'needs_owner', 'tracking'] as const satisfies readonly TaskState[];
const ListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  state: z.enum(TASK_STATES).optional(),
});
const OverviewQuery = z.object({
  // 100 by default, as before paging, so a page that does not page yet still shows as much.
  limit: z.coerce.number().int().min(1).max(100).default(100),
  /** updated_at of the last finished task already shown: the next page starts after it. */
  cursor: z.coerce.number().int().min(0).optional(),
  project: z.string().min(1).max(64).optional(),
  origin: z.enum(['owner', 'bug']).optional(),
  priority: z.enum(PRIORITIES).optional(),
  q: z.string().trim().max(200).optional(),
});
/** What a caller may change on a task directly. Its state moves only through the task's own actions. */
const PatchBody = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().min(1).max(20_000).optional(),
}).strict().refine((b) => b.title !== undefined || b.description !== undefined, 'Nothing to update');

// ─── POST /api/tasks ──────────────────────────────────────────────────────────
tasksRouter.post('/', (req, res) => {
  const parsed = CreateTaskBody.safeParse(req.body);
  if (!parsed.success) {
    invalid(res, parsed.error);
    return;
  }

  const body = parsed.data;
  if (body.parts) {
    const verified = listRepos().filter((r) => r.verified).map((r) => r.id);
    const parts = validSplit(body.parts.map((p) => ({
      projectId: p.repoId, title: p.title, description: p.description?.trim() || body.description, dependsOn: p.dependsOn ?? [], gate: p.gate ?? 'start',
    })), verified);
    if (!parts || parts.length !== body.parts.length) {
      res.status(400).json({ error: 'Each part needs a confirmed project, and the parts must cover at least two projects' });
      return;
    }
    const parent = createTask(body.title, body.description, { priority: body.priority });
    const children = splitIntoSubtasks(parent.id, parts, { autoStart: body.autoStart ?? body.start !== false });
    kickScheduler();
    res.status(201).json({ ...getTask(parent.id), children: children.map((c) => c.id), startError: null });
    return;
  }

  for (const d of body.dependsOn ?? []) {
    if (!getTask(d.id)) { res.status(400).json({ error: `No task ${d.id} to depend on` }); return; }
  }
  const metadata = body.repoId ? { plannedProject: body.repoId, ...(body.branch ? { plannedBranch: body.branch } : {}) } : undefined;
  const task = createTask(body.title, body.description, { priority: body.priority, autoStart: body.autoStart, metadata });
  const id = task.id;
  try {
    for (const d of body.dependsOn ?? []) addDependency(id, d.id, d.gate);
  } catch (err) {
    linkFailed(res, err);
    return;
  }
  // Waiting for another task to pass review: the scheduler starts it then, not now.
  const held = unmetDependencies(id, 'start').length > 0;
  if (held && body.start !== false && !body.autoStart) updateBoardFields(id, { autoStart: true });
  if (body.autoStart || held) {
    kickScheduler();
    res.status(201).json({ ...getTask(id), startError: null });
    return;
  }

  // The task exists either way; a start that is refused is reported alongside it.
  let startError: string | null = null;
  if (body.start !== false) {
    try {
      startTask(id, parsed.data.repoId ?? null, { branch: parsed.data.branch });
    } catch (err) {
      if (!(err instanceof StartError)) throw err;
      startError = err.message;
    }
  }
  res.status(201).json({ ...task, startError });
});

// ─── POST /api/tasks/:id/start ────────────────────────────────────────────────
tasksRouter.post('/:id/start', (req, res) => {
  const parsed = StartBody.safeParse(req.body);
  if (!parsed.success) { invalid(res, parsed.error, 'repoId and branch must be text'); return; }
  try {
    startTask(req.params['id'], parsed.data.repoId ?? null, { branch: parsed.data.branch });
    res.status(202).json({ ok: true });
  } catch (err) {
    if (!(err instanceof StartError)) throw err;
    res.status(409).json({ error: err.message });
  }
});

// ─── POST /api/tasks/:id/approval ─────────────────────────────────────────────
// Ask (again) for the owner's yes to merge the task into staging, for its current commit.
tasksRouter.post('/:id/approval', (req, res) => {
  try {
    res.status(201).json(publicApproval(requestReleaseApproval(req.params['id'])));
  } catch (err) {
    if (!(err instanceof ApprovalError)) throw err;
    res.status(err.status).json({ error: err.message });
  }
});

// ─── POST /api/tasks/:id/try-again · /api/tasks/:id/accept ────────────────────
// A task that stopped at the round limit: one more round for the Builder (with an optional
// note for the team), or the change taken as it is, on to the usual approval. Only the owner
// at the UI may do either.
tasksRouter.post('/:id/try-again', (req, res) => {
  if (!ownerAtUi(res, 'Trying again must be asked for in the FryDay UI')) return;
  const id = req.params['id']!;
  if (!getTask(id)) { fail(res, 404, 'Task not found'); return; }
  const body = NoteBody.safeParse(req.body ?? {});
  if (!body.success) { invalid(res, body.error); return; }
  if (!stoppedChoices(id).tryAgain) { fail(res, 409, 'This task is not waiting for you to try again'); return; }
  const note = body.data.note?.trim() ?? '';
  if (note) addMessage(id, 'owner', 'note', note);
  markNotesHandled(id);
  void tryAgainAfterStop(id).catch((err) => {
    console.error(`[fryday-core] trying ${id} again failed:`, err);
    setTaskNote(id, `Could not start again: ${err instanceof Error ? err.message : String(err)}`);
  });
  res.status(202).json({ ok: true });
});

tasksRouter.post('/:id/accept', (req, res) => {
  if (res.locals['authVia'] !== 'cookie') { res.status(403).json({ error: 'Accepting a change must be done in the FryDay UI' }); return; }
  const id = req.params['id']!;
  if (!getTask(id)) { res.status(404).json({ error: 'Task not found' }); return; }
  try {
    acceptAsItIs(id);
    res.json({ ok: true });
  } catch (err) {
    if (!(err instanceof StoppedError)) throw err;
    res.status(err.status).json({ error: err.message });
  }
});

// ─── POST /api/tasks/:id/retry-stage ──────────────────────────────────────────
// A stage stopped before it finished (an agent failed or ran out of time, checks could not
// run): start it again as it is. Local work only; nothing is pushed. The owner's, at the UI.
tasksRouter.post('/:id/retry-stage', (req, res) => {
  if (!ownerAtUi(res, 'Start a stage again from the FryDay UI')) return;
  const id = req.params['id']!;
  if (!getTask(id)) { fail(res, 404, 'Task not found'); return; }
  retryStalledStage(id).then((stage) => res.status(202).json({ ok: true, stage })).catch((err) => {
    if (err instanceof StoppedError) { fail(res, err.status, err.message); return; }
    console.error('[fryday-core] starting a stage again failed:', err);
    fail(res, 500, 'It could not be started; see the core log');
  });
});

// ─── POST /api/tasks/:id/stop · /api/tasks/:id/send-back ──────────────────────
// Stop: agents stopped, open tickets withdrawn, a followed deploy let go of; nothing undone.
// Send back: the owner tried the work and it is not right; one more Builder round with their
// words. Both are the owner's, at the UI only.
function stoppedReply(res: express.Response, work: () => Promise<void>): void {
  work().then(() => res.json({ ok: true })).catch((err) => {
    if (err instanceof StoppedError) { res.status(err.status).json({ error: err.message }); return; }
    console.error('[fryday-core] task action failed:', err);
    res.status(500).json({ error: 'It could not be done; see the core log' });
  });
}

tasksRouter.post('/:id/stop', (req, res) => {
  if (res.locals['authVia'] !== 'cookie') { res.status(403).json({ error: 'Stop a task from the FryDay UI' }); return; }
  const id = req.params['id']!;
  if (!getTask(id)) { res.status(404).json({ error: 'Task not found' }); return; }
  stoppedReply(res, () => stopTask(id));
});

tasksRouter.post('/:id/send-back', (req, res) => {
  if (!ownerAtUi(res, 'Send work back from the FryDay UI')) return;
  const id = req.params['id']!;
  if (!getTask(id)) { fail(res, 404, 'Task not found'); return; }
  const body = NoteBody.safeParse(req.body ?? {});
  if (!body.success) { invalid(res, body.error); return; }
  const note = body.data.note ?? '';
  stoppedReply(res, async () => { await sendBackToBuilder(id, note); markNotesHandled(id); });
});

// ─── POST /api/tasks/:id/release/revert ───────────────────────────────────────
// Undo the task's merge on staging with a revert commit. Only the owner at the UI may do this.
tasksRouter.post('/:id/release/revert', (req, res) => {
  if (res.locals['authVia'] !== 'cookie') { res.status(403).json({ error: 'A revert must be confirmed in the Fryday UI' }); return; }
  const release = latestRelease(req.params['id']);
  if (!release || release.state !== 'pushed' || !release.merge_sha) {
    res.status(409).json({ error: 'There is no merge on staging to revert for this task' });
    return;
  }
  const id = req.params['id'];
  void revertTaskRelease(id).catch((err) => {
    console.error(`[fryday-core] revert for ${id} failed:`, err);
    setTaskNote(id, `The revert failed: ${err instanceof ReleaseError || err instanceof Error ? err.message : String(err)}`);
  });
  res.status(202).json({ ok: true });
});

// ─── POST /api/tasks/:id/deploy ───────────────────────────────────────────────
// Deploy what is on staging (the first time for a project with no deployer yet, or again after
// a deploy that failed, stopped or was declined). The job is found first when the project has
// none. The owner pressing this at the UI is the yes for a job they know; otherwise it becomes
// a decision. What happened is said in the task's chat.
tasksRouter.post('/:id/deploy', async (req, res) => {
  const id = req.params['id']!;
  const release = latestRelease(id);
  if (!release || release.state !== 'pushed') { res.status(409).json({ error: 'This task has nothing on staging to deploy' }); return; }
  const body = DeployBody.safeParse(req.body ?? {});
  if (!body.success) { invalid(res, body.error, 'job must be the name of a Jenkins job'); return; }
  const job = body.data.job || null;
  const said = await deployForOwner(id, release, { atUi: res.locals['authVia'] === 'cookie', job });
  addMessage(id, 'fryday', 'reply', said);
  const ticket = latestApproval(id);
  res.status(201).json({ message: said, approval: ticket?.state === 'pending' ? publicApproval(ticket) : null });
});

// ─── DELETE /api/tasks/:id/workspace ──────────────────────────────────────────
// Removes the task's worktree and its local branch. Refused while an agent is on it.
tasksRouter.delete('/:id/workspace', (req, res) => {
  const db = getDb();
  const id = req.params['id'];
  const running = db.prepare(`SELECT COUNT(*) AS n FROM runs WHERE task_id = ? AND state = 'running' AND role != 'reflector'`).get(id) as { n: number };
  if (running.n > 0) { res.status(409).json({ error: 'An agent is still working on this task; stop it first' }); return; }
  if (latestRelease(id)?.state === 'running') { res.status(409).json({ error: 'This task is being released right now' }); return; }
  if (isVerifying(id)) { res.status(409).json({ error: 'This task is being verified right now; stop the task first' }); return; }
  res.json({ ok: true, removed: discardWorkspaces(id) });
});

// ─── Documents, thread and questions ──────────────────────────────────────────

// A document for the task. Only before it starts or while it waits for the owner: later nobody would read it.
tasksRouter.post('/:id/attachments', express.raw({ type: 'application/octet-stream', limit: MAX_ATTACHMENT_BYTES }), (req, res) => {
  const task = getTask(req.params['id']!);
  if (!task) { res.status(404).json({ error: 'Task not found' }); return; }
  if (task.state !== 'queued' && task.state !== 'waiting_owner') {
    res.status(409).json({ error: 'Documents can be attached before the task starts, or while it is waiting for your answer' });
    return;
  }
  let name = '';
  try {
    name = decodeURIComponent(String(req.headers['x-file-name'] ?? ''));
  } catch {
    /* handled below */
  }
  if (!name || !Buffer.isBuffer(req.body)) { res.status(400).json({ error: 'Send the file as the request body with its name in x-file-name' }); return; }
  try {
    res.status(201).json(saveAttachment(task.id, getConfig().attachmentsDir, name, req.body));
  } catch (err) {
    if (!(err instanceof AttachmentError)) throw err;
    res.status(400).json({ error: err.message });
  }
});

tasksRouter.post('/:id/messages', (req, res) => {
  const task = getTask(req.params['id']!);
  if (!task) { res.status(404).json({ error: 'Task not found' }); return; }
  const parsed = MessageBody.safeParse(req.body ?? {});
  if (!parsed.success) { invalid(res, parsed.error, parsed.error.issues[0]?.message ?? 'The message is not valid'); return; }
  const message = addMessage(task.id, 'owner', 'note', parsed.data.body);
  // The Lead reads it and answers in the chat; { lead: false } keeps it a plain note.
  if (parsed.data.lead !== false) askLead(task.id);
  res.status(201).json(message);
});

// The owner starts a task the Lead proposed in another project. At the UI only.
tasksRouter.post('/:id/proposals/:mid/start', (req, res) => {
  if (res.locals['authVia'] !== 'cookie') { res.status(403).json({ error: 'Start a proposed task from the FryDay UI' }); return; }
  const id = req.params['id']!;
  if (!getTask(id)) { res.status(404).json({ error: 'Task not found' }); return; }
  try {
    res.status(201).json(startProposal(id, Number(req.params['mid'])));
  } catch (err) {
    if (!(err instanceof LeadError)) throw err;
    res.status(err.status).json({ error: err.message });
  }
});

function questionReply(res: express.Response, work: () => unknown): void {
  try {
    res.json(work());
  } catch (err) {
    if (!(err instanceof QuestionError)) throw err;
    res.status(err.status).json({ error: err.message });
  }
}

tasksRouter.post('/:id/questions/skip', (req, res) => {
  const id = req.params['id']!;
  if (!getTask(id)) { res.status(404).json({ error: 'Task not found' }); return; }
  questionReply(res, () => ({ skipped: skipOpenQuestions(id), resumed: ownerAnswered(id) }));
});

tasksRouter.post('/:id/questions/:qid/answer', (req, res) => {
  const id = req.params['id']!;
  if (!getTask(id)) { res.status(404).json({ error: 'Task not found' }); return; }
  const parsed = AnswerBody.safeParse(req.body ?? {});
  if (!parsed.success) { invalid(res, parsed.error, 'answer must be text'); return; }
  questionReply(res, () => ({ question: answerQuestion(id, req.params['qid']!, parsed.data.answer), resumed: ownerAnswered(id) }));
});

// ─── GET /api/tasks ───────────────────────────────────────────────────────────
tasksRouter.get('/', (req, res) => {
  const query = ListQuery.safeParse(req.query);
  if (!query.success) { invalid(res, query.error); return; }
  const db = getDb();
  const { limit, offset, state } = query.data;

  const where = state ? `WHERE state = ?` : '';
  const params = state ? [state, limit, offset] : [limit, offset];
  const tasks = db.prepare(`SELECT * FROM tasks ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...params);
  const total = (db.prepare(`SELECT COUNT(*) as n FROM tasks ${where}`).get(...(state ? [state] : [])) as { n: number }).n;

  res.json({ tasks, total, limit, offset });
});

// ─── GET /api/tasks/overview ──────────────────────────────────────────────────
// Every recent task with its group, one plain line and its journey (the simple UI's list).
// Registered before /:id, so "overview" is never read as a task id.
tasksRouter.get('/overview', (req, res) => {
  const query = OverviewQuery.safeParse(req.query);
  if (!query.success) { invalid(res, query.error); return; }
  res.json(overviewPage(query.data));
});

// ─── GET /api/tasks/:id/story ─────────────────────────────────────────────────
// The team chat, the journey and what is happening now, built from stored facts.
tasksRouter.get('/:id/story', (req, res) => {
  const story = taskStory(req.params['id']!);
  if (!story) { res.status(404).json({ error: 'Task not found' }); return; }
  res.json(story);
});

// Each acceptance criterion with the tests the plan named and what the Checker and testers found.
tasksRouter.get('/:id/trace', (req, res) => {
  const trace = traceability(req.params['id']!);
  if (!trace) { res.status(404).json({ error: 'Task not found' }); return; }
  res.json(trace);
});

// ─── GET /api/tasks/:id/runs ──────────────────────────────────────────────────
// Each agent run on the task, oldest first: what the Tokens and Flow tabs show. No log paths.
tasksRouter.get('/:id/runs', (req, res) => {
  const id = req.params['id']!;
  if (!getTask(id)) { fail(res, 404, 'Task not found'); return; }
  const rows = getDb().prepare(`
    SELECT id, role, round, state, model, engine, error_msg, exit_code, token_limit, started_at, ended_at
    FROM runs WHERE task_id = ? ORDER BY started_at
  `).all(id) as Array<{ id: string; role: string; round: number; state: string; model: string | null; engine: string; error_msg: string | null; exit_code: number | null; token_limit: number | null; started_at: number; ended_at: number | null }>;
  const usage = usageOfTaskRuns(id);
  const packs = getDb().prepare('SELECT role, tokens, created_at FROM context_packs WHERE task_id = ? ORDER BY id').all(id) as Array<{ role: string; tokens: number; created_at: number }>;
  res.json({
    // The code core found by search and gave to agents, instead of them reading files for it.
    packs: packs.map((p) => ({ role: p.role, tokens: p.tokens, at: p.created_at })),
    runs: rows.map((r) => {
      const u = usageIn(usage, r.id);
      return {
        id: r.id, role: r.role, round: r.round, state: r.state, model: r.model, engine: r.engine, error: r.error_msg, exitCode: r.exit_code,
        tokenLimit: r.token_limit, startedAt: r.started_at, endedAt: r.ended_at,
        tokens: { counted: countedTokens(u), input: u.inputTokens, output: u.outputTokens, cacheWrite: u.cacheWriteTokens, reused: u.cacheReadTokens },
      };
    }),
  });
});

// ─── GET /api/tasks/:id/evidence ──────────────────────────────────────────────
// The screenshots core kept for the task, by round, newest round first. Names only: each is
// served by the route below.
tasksRouter.get('/:id/evidence', (req, res) => {
  const id = req.params['id']!;
  if (!/^T-\d+$/.test(id) || !getTask(id)) { fail(res, 404, 'Task not found'); return; }
  let folders: string[] = [];
  try { folders = fs.readdirSync(path.dirname(evidenceDir(id, 1))); } catch { /* nothing kept yet */ }
  const rounds = folders.flatMap((f) => (/^r(\d+)$/.exec(f) ? [Number(f.slice(1))] : [])).sort((a, b) => b - a);
  const evidence = rounds.flatMap((round) => {
    const dir = evidenceDir(id, round);
    let names: string[] = [];
    try { names = fs.readdirSync(dir).filter((n) => /^[\w.-]+\.(png|jpe?g)$/i.test(n)).sort(); } catch { /* no screenshots for this round */ }
    return names.length ? [{ round, shots: names }] : [];
  });
  res.json({ evidence });
});

// ─── GET /api/tasks/:id ───────────────────────────────────────────────────────
tasksRouter.get('/:id', (req, res) => {
  const db = getDb();
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params['id']);
  if (!task) { res.status(404).json({ error: 'Task not found' }); return; }

  const runs = db.prepare('SELECT * FROM runs WHERE task_id = ? ORDER BY started_at DESC').all(req.params['id']);
  const usageByRun = usageOfTaskRuns(req.params['id']);
  const runsWithUsage = (runs as Array<{ id: string } & Record<string, unknown>>).map(({ log_path: _log, ...r }) => ({
    ...r,
    usage: usageIn(usageByRun, r.id),
  }));
  const usage = getTaskUsage(req.params['id']);
  const workspaces = getWorkspaces(req.params['id']).map((w) => ({
    repoId: w.repo_id,
    branch: w.branch,
    baseRef: w.base_ref,
    baseSha: w.base_sha,
    headSha: w.head_sha,
    worktreePath: w.worktree_path,
    removed: w.removed_at !== null,
    files: w.files_json ? JSON.parse(w.files_json) : [],
    // For a task that continues an existing branch.
    targetBranch: w.target_branch,
    targetOwned: w.target_branch ? w.target_owned === 1 : null,
    pushedRef: w.pushed_ref,
    pushedSha: w.pushed_sha,
  }));

  const approval = latestApproval(req.params['id']);
  res.json({
    task, runs: runsWithUsage, usage, workspaces,
    brief: parseBrief((task as { brief_json: string | null }).brief_json),
    questions: listQuestions(req.params['id']),
    attachments: listAttachments(req.params['id']),
    thread: listMessages(req.params['id']),
    rounds: getRounds(req.params['id']),
    approval: approval ? publicApproval(approval) : null,
    release: latestRelease(req.params['id']) ?? null,
    flow: taskFlow(req.params['id']),
    deploy: latestDeploy(req.params['id']) ?? null,
  });
});

// ─── GET /api/tasks/:id/evidence/:round/:name ─────────────────────────────────
// A screenshot a tester took. Only image files core itself kept are served.
tasksRouter.get('/:id/evidence/:round/:name', (req, res) => {
  const round = Number(req.params['round']);
  const name = req.params['name'];
  const id = req.params['id'];
  if (!/^T-\d+$/.test(id) || !Number.isInteger(round) || round < 1 || !/^[\w.-]+\.(png|jpe?g)$/i.test(name) || name.includes('..')) {
    res.status(400).json({ error: 'Not a screenshot' });
    return;
  }
  const file = path.join(evidenceDir(id, round), name);
  if (!fs.existsSync(file)) { res.status(404).json({ error: 'Not found' }); return; }
  res.setHeader('content-type', /\.png$/i.test(name) ? 'image/png' : 'image/jpeg');
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('cache-control', 'private, max-age=3600');
  fs.createReadStream(file).pipe(res);
});

// ─── The board ────────────────────────────────────────────────────────────────
tasksRouter.post('/board/order', (req, res) => {
  const parsed = OrderBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'ids must be a list of task ids' }); return; }
  reorderBacklog(parsed.data.ids);
  kickScheduler();
  res.json({ ok: true });
});

tasksRouter.patch('/:id/board', (req, res) => {
  const parsed = BoardBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'priority must be p0–p3, autoStart true or false, position a whole number' }); return; }
  try {
    const task = updateBoardFields(req.params['id'], parsed.data);
    kickScheduler();
    res.json(task);
  } catch (err) {
    linkFailed(res, err);
  }
});

tasksRouter.post('/:id/dependencies', (req, res) => {
  const parsed = DependencyBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'dependsOn is a task id; gate is start, release or link' }); return; }
  try {
    const dep = addDependency(req.params['id'], parsed.data.dependsOn, parsed.data.gate);
    kickScheduler();
    res.status(201).json(dep);
  } catch (err) {
    linkFailed(res, err);
  }
});

tasksRouter.delete('/:id/dependencies/:dep', (req, res) => {
  if (!removeDependency(req.params['id'], req.params['dep'])) { res.status(404).json({ error: 'No such dependency' }); return; }
  kickScheduler();
  res.json({ ok: true });
});

// ─── PATCH /api/tasks/:id ─────────────────────────────────────────────────────
// The title and description only. A state, plan or metadata is never written from outside:
// those move through the task's own actions, which check every transition.
tasksRouter.patch('/:id', (req, res) => {
  const id = req.params['id']!;
  if (!getTask(id)) { fail(res, 404, 'Task not found'); return; }
  const parsed = PatchBody.safeParse(req.body ?? {});
  if (!parsed.success) { invalid(res, parsed.error, 'Only the title and the description can be changed here'); return; }
  const { title, description } = parsed.data;
  getDb().prepare('UPDATE tasks SET title = COALESCE(?, title), description = COALESCE(?, description), updated_at = ? WHERE id = ?')
    .run(title ?? null, description ?? null, nowMs(), id);
  const updated = getTask(id)!;
  sseEmit({ type: 'task_updated', taskId: id, task: updated });
  res.json(updated);
});

// ─── DELETE /api/tasks/:id ────────────────────────────────────────────────────
// Closing a task goes through the state machine like any other ending, so what follows an
// ending (the initiative's rollup, the scheduler, the owner's notice, the retro) happens too.
tasksRouter.delete('/:id', (req, res) => {
  const id = req.params['id']!;
  const task = getTask(id);
  if (!task) { fail(res, 404, 'Task not found'); return; }
  if (task.state === 'deployed' || task.state === 'failed') { fail(res, 409, 'This task has already ended'); return; }

  const db = getDb();
  const runs = db.prepare(`SELECT id FROM runs WHERE task_id = ? AND state = 'running'`).all(id) as Array<{ id: string }>;
  for (const run of runs) killRun(run.id);

  setTaskState(id, 'failed', 'Closed by you');
  // A service core started for this task is stopped with it.
  void stopTaskWork(id).catch((err) => console.error(`[fryday-core] could not stop the work of ${id}:`, err));
  sseEmit({ type: 'task_cancelled', taskId: id });
  res.json({ ok: true });
});
