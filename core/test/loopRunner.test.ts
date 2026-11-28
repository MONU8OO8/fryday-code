// The agent loop as an engine of the supervisor: refused without a key or a model, started like
// Claude Code when it has both, its usage and structured answer recorded, its token limit kept,
// and never given the Anthropic key.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fryday-loop-runner-')));
process.env.FRYDAY_HOME = tmp;
process.env.FRYDAY_DB = path.join(tmp, 'test.db');
process.env.FRYDAY_CORE_SECRET = 'test-secret-not-a-real-credential';
process.env.FRYDAY_TEST = '1';
process.env.ANTHROPIC_API_KEY = 'sk-ant-should-never-reach-a-loop-run';

import { startStubLlm, type StubLlm } from './fixtures/stub-llm';
import { initDb, getDb } from '../src/db/db';
import { startRun, activeRunIds } from '../src/runner/supervisor';
import { getRunUsage } from '../src/runner/usage';
import { loopRunner, runnerFor, RunnerConfigError } from '../src/runner/runners';
import { saveProviderKey, removeProviderKey, providerKeySet } from '../src/runner/keys';
import { updateSettings, defaultSettings, SettingsError } from '../src/settings';

const skip = !['darwin', 'linux'].includes(process.platform);
const ws = path.join(tmp, 'worktrees', 'T-9');
let stub: StubLlm;

before(async () => {
  stub = await startStubLlm();
  process.env.FRYDAY_LOOP_BASE_URL = `${stub.url}/v1`;
  initDb(process.env.FRYDAY_DB!);
  fs.mkdirSync(path.join(ws, 'src'), { recursive: true });
  fs.writeFileSync(path.join(ws, 'src', 'a.js'), 'exports.a = 1;\n');
});
after(async () => { await stub.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const row = (id: string) => getDb().prepare('SELECT * FROM runs WHERE id = ?').get(id) as Record<string, any>;
async function settle(id: string): Promise<void> {
  const start = Date.now();
  while (activeRunIds().includes(id)) {
    if (Date.now() - start > 60_000) throw new Error('the run did not end');
    await new Promise((r) => setTimeout(r, 100));
  }
}
const useLoop = (role: string, over: Record<string, unknown> = {}) =>
  updateSettings({ providersAcrossProjects: ['openai'], roles: { [role]: { engine: 'loop', provider: 'openai', apiModel: 'gpt-test-1', ...over } } as never });

test('settings: the loop needs a model id; any role may use it', () => {
  assert.throws(() => updateSettings({ roles: { coder: { engine: 'loop', apiModel: '' } } } as never), SettingsError);
  assert.throws(() => updateSettings({ roles: { coder: { engine: 'loop', apiModel: 'gpt 5; rm -rf /' } } } as never), SettingsError);
  useLoop('coder');
  useLoop('fryday');
  updateSettings({ roles: defaultSettings().roles });
  assert.equal(runnerFor('loop'), loopRunner);
  assert.deepEqual(loopRunner.caps, { guardHook: true, structuredOutput: true, osSandbox: 'shell', budgetStop: false, resume: false, roles: ['fryday', 'analyst', 'planner', 'coder', 'tester', 'api_tester', 'ui_tester', 'reflector', 'system'] });
});

test('a run is refused without the provider key, and a key is kept for the owner only', () => {
  removeProviderKey('openai');
  assert.throws(() => loopRunner.prepare({ runId: 'r-x', role: 'coder', provider: 'openai', model: 'gpt-test-1', effort: 'low', budgetUsd: 1, prompt: 'p', workspacePath: ws }), RunnerConfigError);
  saveProviderKey('openai', 'sk-test-runner-key-0123456789');
  assert.equal(providerKeySet('openai'), true);
  assert.equal((fs.statSync(path.join(tmp, 'keys', 'openai.key')).mode & 0o777).toString(8), '600');
  assert.equal((fs.statSync(path.join(tmp, 'keys')).mode & 0o777).toString(8), '700');
});

test('a Planner on the loop through the supervisor: answer and usage recorded, no Anthropic key in its environment', { skip }, async () => {
  useLoop('planner');
  try {
    const plan = { summary: 's', approach: 'a', flow: [], files: ['src/a.js'], criteria: ['c'], testPlan: ['t'], risks: [], questions: [] };
    stub.script([
      { calls: [{ name: 'Bash', args: { command: 'echo "ENV:$ANTHROPIC_API_KEY"' } }], usage: { input: 1200, output: 40, cached: 200 } },
      { calls: [{ name: 'Read', args: { file_path: 'src/a.js' } }] },
      { calls: [{ name: 'StructuredOutput', args: plan }], usage: { input: 900, output: 60 } },
    ]);
    const { PLAN_SCHEMA } = await import('../src/pipeline/review');
    const h = startRun({ taskId: null, role: 'planner', prompt: 'Plan it.', appendSystemPrompt: 'You are the Planner.', jsonSchema: PLAN_SCHEMA as never, cwd: ws, workspacePath: ws });
    await settle(h.runId);
    const r = row(h.runId);
    assert.equal(r.engine, 'loop');
    assert.equal(r.state, 'completed');
    assert.equal(r.model, 'gpt-test-1');
    assert.deepEqual(JSON.parse(r.output_json), plan);
    const usage = getRunUsage(h.runId);
    assert.equal(usage.inputTokens, 1000 + 100 + 900);
    assert.equal(usage.cacheReadTokens, 200);
    const log = fs.readFileSync(r.log_path, 'utf8');
    assert.match(log, /There is no tool \\"Bash\\"/, 'the Planner is not even offered a shell');
    assert.equal(log.includes('sk-ant-'), false);
    assert.equal(log.includes('sk-test-runner-key'), false);
  } finally {
    updateSettings({ roles: defaultSettings().roles });
  }
});

test('the token limit stops a loop run like any other', { skip }, async () => {
  useLoop('coder', { tokenLimit: 5000 });
  try {
    stub.script([
      { calls: [{ name: 'Bash', args: { command: 'sleep 8; echo late' } }], usage: { input: 9000, output: 10 } },
      { text: 'should not get here' },
    ]);
    const h = startRun({ taskId: null, role: 'coder', prompt: 'Do it.', cwd: ws, workspacePath: ws });
    await settle(h.runId);
    assert.equal(row(h.runId).state, 'budget');
  } finally {
    updateSettings({ roles: defaultSettings().roles });
  }
});
