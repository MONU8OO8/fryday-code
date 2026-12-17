// The API contract the dashboard relies on: one error shape, validated input, a task's state
// moved only through the state machine, paging and filters on the overview, the new read
// routes, and a live stream that keeps ids and replays what a reconnecting page missed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fryday-api-'));
process.env.FRYDAY_HOME = tmp;
process.env.FRYDAY_DB = path.join(tmp, 'test.db');
process.env.FRYDAY_RUNS = path.join(tmp, 'runs');
process.env.FRYDAY_CORE_SECRET = 'test-secret-not-a-real-credential';
process.env.FRYDAY_MAC_NOTIFY = 'off';
process.env.FRYDAY_INDEX = 'off';

import express from 'express';
import { getDb, initDb, nowMs } from '../src/db/db';
import { createTask, getTask, setTaskState } from '../src/pipeline/taskState';
import { listMessages } from '../src/pipeline/thread';
import { evidenceDir } from '../src/pipeline/verifyFlow';
import { errorEnvelope } from '../src/api/respond';
import { tasksRouter } from '../src/api/tasks';
import { approvalsRouter } from '../src/api/approvals';
import { usageRouter } from '../src/api/usage';
import { sseEmit, sseHandler, missedSince } from '../src/api/events';
import { activityRouter } from '../src/api/activity';
import { runnersRouter } from '../src/api/runners';
import { graphRouter } from '../src/api/graph';
import { saveProject as addProject } from '../src/registry/registry';
import { addMessage } from '../src/pipeline/thread';

let server: http.Server;
let base = '';

before(async () => {
  initDb(process.env.FRYDAY_DB!);
  const app = express();
  app.use(errorEnvelope);
  app.use(express.json());
  // The owner at the UI, unless the test says it is a caller holding the install's token.
  app.use((req, res, next) => { res.locals['authVia'] = req.headers['x-test-via'] === 'token' ? 'token' : 'cookie'; next(); });
  app.get('/api/events', sseHandler);
  app.use('/api/tasks', tasksRouter);
  app.use('/api/approvals', approvalsRouter);
  app.use('/api/usage', usageRouter);
  app.use('/api/activity', activityRouter);
  app.use('/api/runners', runnersRouter);
  app.use('/api/graph', graphRouter);
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
});
after(() => {
  server.closeAllConnections();
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const call = async (method: string, p: string, body?: unknown) => {
  const res = await fetch(`${base}${p}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

function addRun(taskId: string, role: string, usage: { input: number; output: number; read: number; write: number }): string {
  const id = `run-${Math.random().toString(36).slice(2)}`;
  getDb().prepare(`INSERT INTO runs (id, task_id, role, round, state, model, log_path, started_at, ended_at, error_msg) VALUES (?, ?, ?, 1, 'failed', 'claude-sonnet', ?, ?, ?, 'it stopped')`)
    .run(id, taskId, role, path.join(tmp, `${id}.jsonl`), nowMs(), nowMs());
  getDb().prepare(`INSERT INTO usage_events (id, run_id, task_id, message_id, event_type, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, recorded_at)
    VALUES (?, ?, ?, NULL, 'result', ?, ?, ?, ?, 1.5, ?)`).run(`${id}:result`, id, taskId, usage.input, usage.output, usage.read, usage.write, nowMs());
  return id;
}

test('every error has one shape: a sentence, a stable code, and the fields that were wrong', async () => {
  const missing = await call('GET', '/tasks/T-404');
  assert.equal(missing.status, 404);
  assert.deepEqual([missing.body['error'], missing.body['code']], ['Task not found', 'not_found']);

  const bad = await call('POST', '/tasks', { title: '' });
  assert.equal(bad.status, 400);
  assert.equal(bad.body['code'], 'invalid');
  const issues = (bad.body['details'] as { issues: Array<{ path: string }> }).issues;
  assert.ok(issues.some((i) => i.path === 'title') && issues.some((i) => i.path === 'description'));

  assert.equal((await call('GET', '/tasks?limit=lots')).body['code'], 'invalid');
  assert.equal((await call('GET', '/tasks?state=dancing')).status, 400);
  assert.equal((await call('GET', '/tasks?limit=2')).status, 200);
});

test('PATCH changes the title or description only: a state, plan or metadata is refused', async () => {
  const task = createTask('Old title', 'Old words');
  for (const body of [{ state: 'deployed' }, { plan_json: '{}' }, { metadata_json: '{}' }, { title: 'x', state: 'deployed' }, {}]) {
    const res = await call('PATCH', `/tasks/${task.id}`, body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  assert.equal(getTask(task.id)!.state, 'queued');
  const ok = await call('PATCH', `/tasks/${task.id}`, { title: '  New title  ' });
  assert.equal(ok.status, 200);
  assert.equal(getTask(task.id)!.title, 'New title');
  assert.equal(getTask(task.id)!.description, 'Old words');
});

test('closing a task goes through the state machine, and an ended task cannot be closed again', async () => {
  const task = createTask('To close', 'Close me');
  setTaskState(task.id, 'intake', 'Reading the task');
  const res = await call('DELETE', `/tasks/${task.id}`);
  assert.equal(res.status, 200);
  assert.equal(getTask(task.id)!.state, 'failed');
  assert.ok(listMessages(task.id).some((m) => m.kind === 'event' && m.body === 'Closed by you'), 'the ending is said on the task like any other');
  assert.equal((await call('DELETE', `/tasks/${task.id}`)).status, 409);
});

test("a task's runs come with their model, error and tokens, and no log path", async () => {
  const task = createTask('Runs', 'Has runs');
  addRun(task.id, 'planner', { input: 100, output: 50, read: 1000, write: 20 });
  const res = await call('GET', `/tasks/${task.id}/runs`);
  assert.equal(res.status, 200);
  const [run] = res.body['runs'] as Array<Record<string, unknown>>;
  assert.equal(run!['model'], 'claude-sonnet');
  assert.equal(run!['error'], 'it stopped');
  assert.deepEqual(run!['tokens'], { counted: 170, input: 100, output: 50, cacheWrite: 20, reused: 1000 });
  assert.equal(JSON.stringify(res.body).includes('log_path'), false);
  assert.equal(JSON.stringify(res.body).includes('cost'), false, 'no money figure');
  const detail = await call('GET', `/tasks/${task.id}`);
  assert.equal(JSON.stringify(detail.body).includes('.jsonl'), false, 'the task detail no longer gives log paths');
});

test('evidence: the screenshots kept are listed by round, and only image names under the task are served', async () => {
  const task = createTask('Shots', 'Has screenshots');
  fs.mkdirSync(evidenceDir(task.id, 2), { recursive: true });
  fs.writeFileSync(path.join(evidenceDir(task.id, 2), 'sweep-1-home-phone.jpg'), 'jpg');
  fs.writeFileSync(path.join(evidenceDir(task.id, 2), 'notes.txt'), 'not a shot');
  const list = await call('GET', `/tasks/${task.id}/evidence`);
  assert.deepEqual(list.body['evidence'], [{ round: 2, shots: ['sweep-1-home-phone.jpg'] }]);
  assert.equal((await fetch(`${base}/tasks/${task.id}/evidence/2/sweep-1-home-phone.jpg`)).status, 200);
  assert.equal((await fetch(`${base}/tasks/${task.id}/evidence/2/notes.txt`)).status, 400);
  assert.equal((await fetch(`${base}/tasks/${task.id}/evidence/2/..%2F..%2Ftest.db`)).status, 400);
  assert.equal((await call('GET', '/tasks/T-404/evidence')).status, 404);
});

test('the overview: every open task, finished ones a page at a time, and filters', async () => {
  getDb().exec('DELETE FROM task_messages; DELETE FROM usage_events; DELETE FROM runs; DELETE FROM approvals; DELETE FROM tasks');
  const open = createTask('Still open', 'open');
  const done: string[] = [];
  for (let i = 0; i < 5; i++) {
    const t = createTask(`Finished ${i}`, 'done');
    setTaskState(t.id, 'failed', 'stopped');
    getDb().prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(1_000_000 + i, t.id);
    done.push(t.id);
  }
  const bug = createTask('Bug: the cart is empty', 'a bug', { origin: 'bug' });

  const first = await call('GET', '/tasks/overview?limit=2');
  const ids = (first.body['tasks'] as Array<{ id: string }>).map((t) => t.id);
  assert.ok(ids.includes(open.id) && ids.includes(bug.id), 'open tasks are all there');
  assert.ok(ids.includes(done[4]!) && ids.includes(done[3]!) && !ids.includes(done[2]!), 'the two newest finished ones');
  assert.equal(first.body['nextCursor'], 1_000_003);

  const second = await call('GET', `/tasks/overview?limit=2&cursor=${first.body['nextCursor']}`);
  assert.deepEqual((second.body['tasks'] as Array<{ id: string }>).map((t) => t.id).sort(), [done[1]!, done[2]!].sort(), 'the next page has finished tasks only');
  const last = await call('GET', `/tasks/overview?limit=2&cursor=${second.body['nextCursor']}`);
  assert.deepEqual((last.body['tasks'] as Array<{ id: string }>).map((t) => t.id), [done[0]!]);
  assert.equal(last.body['nextCursor'], null);

  assert.deepEqual(((await call('GET', '/tasks/overview?origin=bug')).body['tasks'] as Array<{ id: string }>).map((t) => t.id), [bug.id]);
  assert.deepEqual(((await call('GET', '/tasks/overview?q=cart')).body['tasks'] as Array<{ id: string }>).map((t) => t.id), [bug.id]);
  assert.deepEqual(((await call('GET', `/tasks/overview?q=${open.id}`)).body['tasks'] as Array<{ id: string }>).map((t) => t.id), [open.id]);
  assert.equal(((await call('GET', '/tasks/overview?q=100%25')).body['tasks'] as unknown[]).length, 0, 'a % in the search is a character, not a wildcard');
  assert.equal((await call('GET', '/tasks/overview?origin=robot')).status, 400);
});

test('approvals: pending by default, every ticket with state=all, never the one-time code', async () => {
  const task = createTask('Tickets', 'has tickets');
  const add = (id: string, state: string, at: number) => getDb().prepare(`INSERT INTO approvals (id, task_id, action, payload_json, code, state, requested_at) VALUES (?, ?, 'push_branch', '{"summary":"s"}', 'SECRET1', ?, ?)`).run(id, task.id, state, at);
  add('apr-old', 'rejected', 1);
  add('apr-new', 'pending', 2);
  const pending = await call('GET', '/approvals');
  assert.deepEqual((pending.body['approvals'] as Array<{ id: string }>).map((a) => a.id), ['apr-new']);
  const all = await call('GET', '/approvals?state=all&limit=10');
  assert.deepEqual((all.body['approvals'] as Array<{ id: string }>).map((a) => a.id), ['apr-new', 'apr-old']);
  assert.equal(JSON.stringify(all.body).includes('SECRET1'), false);
  assert.equal((await call('GET', '/approvals?state=some')).status, 400);
});

test('usage per day: a row for each of the last days, tokens counted and reused, by role, no money', async () => {
  const task = createTask('Usage', 'tokens');
  addRun(task.id, 'coder', { input: 10, output: 5, read: 300, write: 1 });
  const res = await call('GET', '/usage/series?days=3');
  const series = res.body['series'] as Array<{ day: string; counted: number; reused: number; byRole: Record<string, number> }>;
  assert.equal(series.length, 3);
  const today = series.at(-1)!;
  assert.ok(today.counted >= 16 && today.reused >= 300);
  assert.ok((today.byRole['coder'] ?? 0) >= 16);
  assert.equal(JSON.stringify(res.body).includes('cost'), false);
});

/** Read an SSE stream until `count` data frames arrived. */
function readEvents(url: string, headers: Record<string, string>, count: number): Promise<Array<{ id: number | null; data: Record<string, unknown> }>> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { headers }, (res) => {
      let buf = '';
      const out: Array<{ id: number | null; data: Record<string, unknown> }> = [];
      res.on('data', (chunk: Buffer) => {
        buf += chunk.toString();
        let i: number;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const frame = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const data = /^data: (.*)$/m.exec(frame)?.[1];
          if (!data) continue;
          const id = /^id: (\d+)$/m.exec(frame)?.[1];
          out.push({ id: id ? Number(id) : null, data: JSON.parse(data) });
          if (out.length >= count) { req.destroy(); resolve(out); return; }
        }
      });
    });
    req.on('error', (err) => { if ((err as NodeJS.ErrnoException).code !== 'ECONNRESET') reject(err); });
    setTimeout(() => { req.destroy(); reject(new Error('timed out waiting for events')); }, 3000);
  });
}

test('the live stream: every event has an id, a reconnect gets what it missed, and a task stream only its own', async () => {
  sseEmit({ type: 'task_updated', taskId: 'T-1' });
  const mark = (missedSince(0) ?? []).at(-1)!.id;
  sseEmit({ type: 'task_updated', taskId: 'T-1' });
  sseEmit({ type: 'task_updated', taskId: 'T-2' });
  sseEmit({ type: 'lessons_updated' });
  sseEmit({ type: 'health' });

  const replay = await readEvents(`${base}/events`, { 'last-event-id': String(mark) }, 5);
  assert.equal(replay[0]!.data['type'], 'connected');
  assert.deepEqual(replay.slice(1).map((e) => [e.id, e.data['type'], e.data['taskId'] ?? null]),
    [[mark + 1, 'task_updated', 'T-1'], [mark + 2, 'task_updated', 'T-2'], [mark + 3, 'lessons_updated', null], [mark + 4, 'health', null]]);

  const filtered = await readEvents(`${base}/events?taskId=T-1`, { 'last-event-id': String(mark) }, 3);
  assert.deepEqual(filtered.slice(1).map((e) => e.data['type']), ['task_updated', 'health'], "another task's events and lessons are not sent to T-1's stream");

  for (let i = 0; i < 600; i++) sseEmit({ type: 'run_event', taskId: 'T-3' });
  assert.equal(missedSince(mark), null, 'too old: no longer kept');
  const resync = await readEvents(`${base}/events`, { 'last-event-id': String(mark) }, 2);
  assert.equal(resync[1]!.data['type'], 'resync', 'a page that missed too much is told to load afresh');
});

test("activity: what happened across tasks, newest first, the chat's own words, no Lead proposal JSON", async () => {
  const a = createTask('Activity A', 'a');
  const b = createTask('Activity B', 'b');
  addMessage(a.id, 'fryday', 'event', 'Planning:   the plan is ready');
  addMessage(b.id, 'coder', 'event', 'Round 1: building');
  addMessage(b.id, 'fryday', 'proposal', '{"projectId":"x"}');
  addMessage(a.id, 'owner', 'note', 'Please keep the old export working');
  const res = await call('GET', '/activity?limit=3');
  const items = res.body['items'] as Array<{ taskId: string; taskTitle: string; author: string; kind: string; text: string }>;
  assert.deepEqual(items.map((i) => [i.taskId, i.kind, i.text]), [
    [a.id, 'note', 'Please keep the old export working'], [b.id, 'event', 'Round 1: building'], [a.id, 'event', 'Planning: the plan is ready'],
  ]);
  assert.equal(items[1]!.taskTitle, 'Activity B');
  assert.equal((await call('GET', '/activity?limit=0')).status, 400);
});

test('the overview says which station of the team room each moving task is at', async () => {
  const t = createTask('Station', 'where is it');
  setTaskState(t.id, 'intake', 'Reading the task');
  const item = ((await call('GET', '/tasks/overview')).body['tasks'] as Array<{ id: string; station: string | null }>).find((i) => i.id === t.id)!;
  assert.equal(item.station, 'analyst');
  const queued = createTask('Waiting', 'not started');
  assert.equal(((await call('GET', '/tasks/overview')).body['tasks'] as Array<{ id: string; station: string | null }>).find((i) => i.id === queued.id)!.station, null);
});

test('provider keys: only the owner at the UI sets one, none is ever returned, an unknown provider is a 404', async () => {
  const key = 'sk-api-test-key-0123456789abcdef';
  const asToken = (method: string, p: string, body?: unknown) => fetch(`${base}${p}`, { method, headers: { 'content-type': 'application/json', 'x-test-via': 'token' }, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.equal((await asToken('PUT', '/runners/providers/openai/key', { key })).status, 403, 'a caller with the token cannot set it');
  assert.equal((await asToken('POST', '/runners/providers/openai/check')).status, 403);
  assert.equal((await call('PUT', '/runners/providers/mistral/key', { key })).status, 404);
  assert.equal((await call('PUT', '/runners/providers/openai/key', { key: 'short' })).body['code'], 'invalid');
  const set = await call('PUT', '/runners/providers/openai/key', { key });
  assert.equal(set.status, 200);
  const all = JSON.stringify((await call('GET', '/runners')).body);
  assert.equal(all.includes(key), false, 'the key is never returned');
  assert.match(all, /"id":"openai","name":"OpenAI \(GPT\)","company":"OpenAI","keySet":true/);
  assert.equal((await call('DELETE', '/runners/providers/openai/key')).status, 200);
  assert.match(JSON.stringify((await call('GET', '/runners')).body), /"id":"openai"[^}]*"keySet":false/);
  assert.equal((await call('POST', '/runners/providers/openai/check')).status, 409, 'no key: nothing to check');
});

test('code across projects is the owner\'s to search, at the UI; a token is refused; the question is checked', async () => {
  addProject({ id: 'searched', name: 'Searched', localPath: '/repos/searched', prodBranch: 'main' });
  const asToken = await fetch(`${base}/graph/search?q=discount`, { headers: { 'x-test-via': 'token' } });
  assert.equal(asToken.status, 403);
  assert.equal((await call('GET', '/graph/search?q=x')).status, 400);
  assert.equal((await call('GET', '/graph/search?q=discount&project=nope')).status, 404);
  const found = await call('GET', '/graph/search?q=discount');
  assert.equal(found.status, 200);
  assert.deepEqual(found.body['files'], []);
  assert.equal((await call('GET', '/graph/projects/nope/code')).status, 404);
  assert.deepEqual((await call('GET', '/graph/projects/searched/code')).body, { projectId: 'searched', files: 0, areas: [], links: [] });
  const graph = await call('GET', '/graph');
  assert.equal((graph.body['projects'] as Array<{ id: string; index: unknown }>).find((p) => p.id === 'searched')!.index, null);
});
