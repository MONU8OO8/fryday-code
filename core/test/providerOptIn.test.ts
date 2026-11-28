// The agent loop sends prompts (code, tasks, diffs) to OpenAI, Google or xAI only where the owner
// allowed it: per project, and once for the agents whose text spans projects. A refused run never
// starts and never falls back to Claude; the message says what to allow.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fryday-optin-')));
process.env.FRYDAY_HOME = tmp;
process.env.FRYDAY_DB = path.join(tmp, 'test.db');
process.env.FRYDAY_CORE_SECRET = 'test-secret-not-a-real-credential';
process.env.FRYDAY_TEST = '1';

import express from 'express';
import { startStubLlm, type StubLlm } from './fixtures/stub-llm';
import { initDb, getDb } from '../src/db/db';
import { startRun, activeRunIds, ProviderNotAllowedError } from '../src/runner/supervisor';
import { saveProviderKey } from '../src/runner/keys';
import { saveProject, setAllowedProviders, getRepo } from '../src/registry/registry';
import { createTask } from '../src/pipeline/taskState';
import { updateSettings, defaultSettings } from '../src/settings';
import { registryRouter } from '../src/api/registry';
import { errorEnvelope } from '../src/api/respond';

const ws = path.join(tmp, 'worktrees', 'T-1');
let stub: StubLlm;
before(async () => {
  stub = await startStubLlm();
  process.env.FRYDAY_LOOP_BASE_URL = `${stub.url}/v1`;
  initDb(process.env.FRYDAY_DB!);
  fs.mkdirSync(ws, { recursive: true });
  saveProject({ id: 'shop', name: 'Shop', localPath: tmp, prodBranch: 'main', verified: true });
  saveProviderKey('openai', 'sk-optin-test-key-0123456789');
  updateSettings({ roles: { planner: { engine: 'loop', provider: 'openai', apiModel: 'gpt-test' }, fryday: { engine: 'loop', provider: 'openai', apiModel: 'gpt-test' } } } as never);
});
after(async () => { updateSettings({ roles: defaultSettings().roles }); await stub.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const runs = () => (getDb().prepare('SELECT COUNT(*) AS n FROM runs').get() as { n: number }).n;
const settle = async () => { while (activeRunIds().length) await new Promise((r) => setTimeout(r, 50)); };

test('a project that has not allowed OpenAI is never sent to it, and nothing falls back to Claude', async () => {
  const task = createTask('Plan', 'p', { metadata: { plannedProject: 'shop' } });
  assert.deepEqual(getRepo('shop')!.allowedProviders, [], 'nothing is allowed until the owner says so');
  assert.throws(() => startRun({ taskId: task.id, role: 'planner', prompt: 'p', cwd: ws, workspacePath: ws }),
    (err: unknown) => err instanceof ProviderNotAllowedError && /Shop has not allowed its code to be sent to OpenAI/.test((err as Error).message));
  assert.equal(runs(), 0, 'no run was started, on any engine');

  setAllowedProviders('shop', ['openai']);
  stub.script([{ text: 'ok' }]);
  const h = startRun({ taskId: task.id, role: 'planner', prompt: 'p', cwd: ws, workspacePath: ws });
  assert.ok(h.runId);
  await settle();
  setAllowedProviders('shop', []);
});

test('the Lead reads across projects: it also needs the install-wide allowance', async () => {
  const task = createTask('Ask', 'q', { metadata: { plannedProject: 'shop' } });
  setAllowedProviders('shop', ['openai']);
  try {
    assert.throws(() => startRun({ taskId: task.id, role: 'fryday', prompt: 'p', cwd: tmp }), /agents that read across your projects may not send them to OpenAI/);
    updateSettings({ providersAcrossProjects: ['openai'] });
    stub.script([{ text: 'ok' }]);
    startRun({ taskId: task.id, role: 'fryday', prompt: 'p', cwd: tmp });
    await settle();
    setAllowedProviders('shop', []);
    assert.throws(() => startRun({ taskId: task.id, role: 'fryday', prompt: 'p', cwd: tmp }), /Shop has not allowed/, 'and still the project of its task');
  } finally {
    updateSettings({ providersAcrossProjects: [] });
    setAllowedProviders('shop', []);
  }
});

test('only the owner at the UI chooses where a project may be sent', async () => {
  const app = express();
  app.use(errorEnvelope);
  app.use(express.json());
  app.use((req, res, next) => { res.locals['authVia'] = req.headers['x-test-via'] === 'token' ? 'token' : 'cookie'; next(); });
  app.use('/api/projects', registryRouter);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/projects/shop/providers`;
  const put = (body: unknown, via?: string) => fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json', ...(via ? { 'x-test-via': via } : {}) }, body: JSON.stringify(body) });
  try {
    assert.equal((await put({ allowed: ['openai'] }, 'token')).status, 403);
    assert.deepEqual(getRepo('shop')!.allowedProviders, []);
    assert.equal((await put({ allowed: ['mistral'] })).status, 400);
    const ok = await put({ allowed: ['xai', 'openai', 'openai'] });
    assert.equal(ok.status, 200);
    assert.deepEqual(((await ok.json()) as { allowedProviders: string[] }).allowedProviders, ['openai', 'xai']);
  } finally {
    setAllowedProviders('shop', []);
    server.closeAllConnections();
    server.close();
  }
});
