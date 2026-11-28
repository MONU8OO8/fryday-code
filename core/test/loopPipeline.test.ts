// A whole task with every agent on FryDay's own tool loop (the engine for OpenAI, Gemini and
// Grok), against a scripted stand-in model on 127.0.0.1: real git, real sandboxed checks, the
// same approvals. And a project that has not allowed the provider: the task goes to the owner
// with the reason, and Claude Code is never started in its place.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const skip = !['darwin', 'linux'].includes(process.platform);
// Under the home folder, like real workspaces, so the sandbox's home rule is in play.
const tmp = path.join(os.homedir(), '.fryday-code', `loop-pipeline-test-${randomBytes(4).toString('hex')}`);
fs.mkdirSync(tmp, { recursive: true });
// Claude Code must never be started here: its stand-in only records that it was.
const claudeCalls = path.join(tmp, 'claude-was-called');
const claudeBin = path.join(tmp, 'claude.sh');
fs.writeFileSync(claudeBin, `#!/bin/sh\necho called >> '${claudeCalls}'\nexit 1\n`, { mode: 0o755 });

process.env.FRYDAY_HOME = tmp;
process.env.FRYDAY_MAC_NOTIFY = 'off';
process.env.FRYDAY_MEMORY_WAIT_MS = '0';
process.env.FRYDAY_DB = path.join(tmp, 'test.db');
process.env.FRYDAY_RUNS = path.join(tmp, 'runs');
process.env.FRYDAY_WORKTREES = path.join(tmp, 'worktrees');
process.env.FRYDAY_SCRATCH = path.join(tmp, 'scratch');
process.env.CLAUDE_BIN = claudeBin;
process.env.FRYDAY_CORE_SECRET = 'test-secret-not-a-real-credential';
process.env.FRYDAY_MAX_AGENTS = '2';
process.env.FRYDAY_RETRY_BACKOFF_MS = '0';
process.env.FRYDAY_TEST = '1';
process.env.ANTHROPIC_API_KEY = 'sk-ant-should-never-reach-a-loop-run';

import { startStubLlm, type StubLlm, type StubStep } from './fixtures/stub-llm';
import { initDb, getDb } from '../src/db/db';
import { saveProject, setAllowedProviders } from '../src/registry/registry';
import { activeRunIds, stopFollowing } from '../src/runner/supervisor';
import { startTask, registerPipeline } from '../src/pipeline/pipeline';
import { getRounds } from '../src/pipeline/rounds';
import { getTask } from '../src/pipeline/taskState';
import { getWorkspaces } from '../src/pipeline/workspaces';
import { updateSettings, defaultSettings } from '../src/settings';
import { saveProviderKey } from '../src/runner/keys';

const origin = path.join(tmp, 'origin.git');
const main = path.join(tmp, 'main');
const sh = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], { encoding: 'utf8' }).trim();

const GOOD_MATH = 'exports.add = (a, b) => a + b;\nexports.mul = (a, b) => a * b;\n';
const BASE_TEST = "const { test } = require('node:test');\nconst assert = require('node:assert');\nconst m = require('../src/math');\ntest('add', () => assert.equal(m.add(2, 3), 5));\n";
const GOOD_TEST = `${BASE_TEST}test('mul', () => assert.equal(m.mul(2, 3), 6));\n`;
const BRIEF = { summary: 'Add mul next to add.', requirements: ['mul(a, b) returns a * b'], areas: ['src/math.js'], assumptions: [], risks: [], questions: [], continueOn: '', continueWhy: '' };
const PLAN = {
  summary: 'Add a mul function next to add.',
  approach: 'Export mul from src/math.js and cover it in test/math.test.js.',
  flow: [{ step: 'call', detail: 'callers require src/math and call mul(a, b)' }],
  files: ['src/math.js', 'test/math.test.js'],
  criteria: ['mul(2, 3) returns 6', 'add keeps working'],
  testPlan: ['node --test'],
  risks: [],
  questions: [],
};
const VERDICT = { verdict: 'pass', summary: 'Meets the criteria.', criteria: PLAN.criteria.map((criterion) => ({ criterion, met: true, evidence: 'ran node --test' })), issues: [] };

const ROLES = ['analyst', 'planner', 'coder', 'tester'] as const;
let stub: StubLlm;

let seq = 0;
function addTask(title: string): string {
  const id = `T-${++seq}`;
  getDb().prepare(`INSERT INTO tasks (id, seq, title, description, state, created_at, updated_at) VALUES (?, ?, ?, ?, 'queued', 0, 0)`)
    .run(id, seq, title, `${title} — details`);
  return id;
}
const note = (id: string) => JSON.parse(getTask(id)!.metadata_json ?? '{}').note as string;
async function runToRest(id: string, project: string): Promise<string> {
  startTask(id, project);
  const start = Date.now();
  while (!['awaiting_approval', 'needs_owner', 'failed'].includes(getTask(id)!.state) || activeRunIds().length > 0) {
    if (Date.now() - start > 90_000) throw new Error(`${id} still ${getTask(id)!.state}: ${note(id)}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  return getTask(id)!.state;
}

before(async () => {
  stub = await startStubLlm();
  process.env.FRYDAY_LOOP_BASE_URL = `${stub.url}/v1`;
  fs.mkdirSync(path.join(main, 'src'), { recursive: true });
  fs.mkdirSync(path.join(main, 'test'), { recursive: true });
  execFileSync('git', ['init', '--bare', '-q', '-b', 'release', origin]);
  execFileSync('git', ['init', '-q', '-b', 'release', main]);
  sh(main, 'config', 'user.name', 'Test');
  sh(main, 'config', 'user.email', 'test@example.invalid');
  fs.writeFileSync(path.join(main, 'src', 'math.js'), 'exports.add = (a, b) => a + b;\n');
  fs.writeFileSync(path.join(main, 'test', 'math.test.js'), BASE_TEST);
  fs.writeFileSync(path.join(main, 'package.json'), '{"name":"scratch","version":"1.0.0"}\n');
  sh(main, 'add', '-A');
  sh(main, 'commit', '-q', '-m', 'init');
  sh(main, 'remote', 'add', 'origin', origin);
  sh(main, 'push', '-q', '-u', 'origin', 'release');

  initDb(process.env.FRYDAY_DB!);
  registerPipeline();
  saveProject({ id: 'allowed', name: 'Allows OpenAI', localPath: main, prodBranch: 'release', testCmd: 'node --test', verified: true });
  saveProject({ id: 'closed', name: 'Keeps its code', localPath: main, prodBranch: 'release', testCmd: 'node --test', verified: true });
  setAllowedProviders('allowed', ['openai']);
  saveProviderKey('openai', 'sk-test-loop-pipeline-0123456789');
  const onLoop = { engine: 'loop', provider: 'openai', apiModel: 'gpt-test-1' };
  updateSettings({ roles: Object.fromEntries(ROLES.map((r) => [r, onLoop])) as never });
});
after(async () => {
  stopFollowing();
  updateSettings({ roles: defaultSettings().roles });
  await stub.close();
  if (!process.env.FRYDAY_KEEP_TEST_HOME) fs.rmSync(tmp, { recursive: true, force: true });
});

test('a whole task on the loop: planned, coded, checked and reviewed, then handed over for approval', { skip }, async () => {
  const answer = (args: unknown): StubStep => ({ calls: [{ name: 'StructuredOutput', args }] });
  stub.script([
    { calls: [{ name: 'Read', args: { file_path: 'src/math.js' } }] },
    answer(BRIEF),
    answer(PLAN),
    { calls: [{ name: 'Write', args: { file_path: 'src/math.js', content: GOOD_MATH } }] },
    { calls: [{ name: 'Write', args: { file_path: 'test/math.test.js', content: GOOD_TEST } }] },
    { calls: [{ name: 'Bash', args: { command: 'node --test' } }] },
    { text: 'Added mul and its test.' },
    { calls: [{ name: 'Bash', args: { command: 'node --test' } }] },
    answer(VERDICT),
  ]);
  const id = addTask('Add mul');
  assert.equal(await runToRest(id, 'allowed'), 'awaiting_approval', note(id));
  assert.match(note(id), /^Passed checks and review in 1 round\./);

  const runs = getDb().prepare('SELECT role, engine, model, state FROM runs WHERE task_id = ? ORDER BY started_at').all(id) as Array<{ role: string; engine: string; model: string; state: string }>;
  assert.deepEqual(runs.map((r) => r.role), [...ROLES]);
  for (const r of runs) assert.deepEqual([r.engine, r.model, r.state], ['loop', 'gpt-test-1', 'completed'], r.role);
  assert.equal(JSON.parse(getTask(id)!.brief_json!).summary, BRIEF.summary);

  const [round] = getRounds(id);
  assert.deepEqual(round!.checks.map((c) => [c.name, c.status]), [['test', 'passed']], 'core ran the checks itself');
  assert.equal(round!.verdict!.verdict, 'pass');
  const [ws] = getWorkspaces(id);
  assert.deepEqual(sh(main, 'diff', '--name-only', `${ws!.base_sha}..${ws!.branch}`).split('\n'), ['src/math.js', 'test/math.test.js']);
  assert.equal(sh(origin, 'for-each-ref', '--format=%(refname)'), 'refs/heads/release', 'nothing was pushed: that waits for the approval');

  // What went to the provider: only function tools, and never the key in a body.
  for (const r of stub.requests) {
    assert.ok((r.body.tools ?? []).every((t: { type: string }) => t.type === 'function'));
    assert.equal(JSON.stringify(r.body).includes('sk-test-loop-pipeline'), false);
    assert.equal(JSON.stringify(r.body).includes('sk-ant-'), false);
  }
  assert.equal(fs.existsSync(claudeCalls), false, 'Claude Code was never started');
});

test('a project that has not allowed the provider: the task goes to the owner with the reason, never to Claude', { skip }, async () => {
  stub.script([]);
  const before = stub.requests.length;
  const id = addTask('Add mul elsewhere');
  assert.equal(await runToRest(id, 'closed'), 'needs_owner');
  assert.match(note(id), /Keeps its code has not allowed its code to be sent to OpenAI/);
  assert.equal(stub.requests.length, before, 'nothing was sent to the provider');
  assert.equal(fs.existsSync(claudeCalls), false, 'and Claude Code was not started in its place');
  assert.equal((getDb().prepare('SELECT COUNT(*) AS n FROM runs WHERE task_id = ?').get(id) as { n: number }).n, 0);
});
