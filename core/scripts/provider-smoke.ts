/**
 * One small real task per provider, every agent on FryDay's own tool loop. PAID: it spends
 * tokens on the owner's own key, so it runs only when asked for by name.
 *
 *   npm run provider-smoke -- --provider openai|gemini|xai --model <model id> --spend
 *
 * The key is the one set on the Connections page (<FRYDAY_HOME>/keys/<provider>.key). It is
 * copied into this run's own scratch state folder (mode 0600) and removed with it afterwards.
 * Everything else is scratch too: a repository with a remote on disk, under
 * ~/.fryday-code/provider-smoke, recreated on each run. The task is "add mul next to add".
 *
 * It checks: the task reaches the owner's approval having passed core's own checks; every
 * agent ran on the loop with that model; every tool call the model asked for got an answer
 * from core (the guard's choke point, runner/loop/runTool.ts); nothing was pushed; the key is
 * in no log; and Claude Code was never started in its place.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const arg = (name: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const provider = arg('--provider');
const model = arg('--model');
if (!process.argv.includes('--spend') || !provider || !model || !['openai', 'gemini', 'xai'].includes(provider)) {
  console.error('This spends tokens on your own key. Run it as: npm run provider-smoke -- --provider openai|gemini|xai --model <model id> --spend');
  process.exit(2);
}

const ownerHome = process.env.FRYDAY_HOME ?? path.join(os.homedir(), '.fryday-code');
const ownerKey = path.join(ownerHome, 'keys', `${provider}.key`);
if (!fs.existsSync(ownerKey)) { console.error(`No ${provider} key is set up: add it on the Connections page first.`); process.exit(2); }
const key = fs.readFileSync(ownerKey, 'utf8').trim();

const root = path.join(os.homedir(), '.fryday-code', 'provider-smoke');
fs.rmSync(root, { recursive: true, force: true });
fs.mkdirSync(root, { recursive: true });
const claudeCalls = path.join(root, 'claude-was-called');
const claudeBin = path.join(root, 'claude.sh');
fs.writeFileSync(claudeBin, `#!/bin/sh\necho called >> '${claudeCalls}'\nexit 1\n`, { mode: 0o755 });
process.env.FRYDAY_HOME = path.join(root, 'state');
for (const k of ['FRYDAY_DB', 'FRYDAY_RUNS', 'FRYDAY_WORKTREES', 'FRYDAY_SCRATCH', 'FRYDAY_CORE_SECRET', 'FRYDAY_TEST', 'FRYDAY_LOOP_BASE_URL']) delete process.env[k];
process.env.FRYDAY_MAC_NOTIFY = 'off';
process.env.CLAUDE_BIN = claudeBin;

import { initDb, getDb } from '../src/db/db';
import { getConfig } from '../src/config';
import { saveProject, setAllowedProviders } from '../src/registry/registry';
import { activeRunIds, stopFollowing } from '../src/runner/supervisor';
import { startTask, registerPipeline } from '../src/pipeline/pipeline';
import { getRounds } from '../src/pipeline/rounds';
import { getTask } from '../src/pipeline/taskState';
import { updateSettings } from '../src/settings';
import { saveProviderKey } from '../src/runner/keys';

const sh = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, '-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.invalid', ...args], { encoding: 'utf8' }).trim();

let failures = 0;
function line(ok: boolean, label: string, detail = ''): void {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label.padEnd(58)} ${detail.replace(/\s+/g, ' ').slice(0, 100)}`);
}

async function main(): Promise<number> {
  const origin = path.join(root, 'origin.git');
  const repo = path.join(root, 'repo');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'test'), { recursive: true });
  execFileSync('git', ['init', '--bare', '-q', '-b', 'main', origin]);
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  fs.writeFileSync(path.join(repo, 'src', 'math.js'), 'exports.add = (a, b) => a + b;\n');
  fs.writeFileSync(path.join(repo, 'test', 'math.test.js'), "const { test } = require('node:test');\nconst assert = require('node:assert');\nconst m = require('../src/math');\ntest('add', () => assert.equal(m.add(2, 3), 5));\n");
  fs.writeFileSync(path.join(repo, 'package.json'), '{"name":"smoke","version":"1.0.0"}\n');
  sh(repo, 'add', '-A');
  sh(repo, 'commit', '-q', '-m', 'init');
  sh(repo, 'remote', 'add', 'origin', origin);
  sh(repo, 'push', '-q', '-u', 'origin', 'main');

  initDb(getConfig().dbPath);
  registerPipeline();
  saveProject({ id: 'smoke', name: 'Smoke repo', localPath: repo, prodBranch: 'main', testCmd: 'node --test', verified: true });
  setAllowedProviders('smoke', [provider!]);
  saveProviderKey(provider as 'openai', key);
  const onLoop = { engine: 'loop', provider, apiModel: model };
  const roles = ['analyst', 'planner', 'coder', 'tester'];
  updateSettings({ roles: Object.fromEntries(roles.map((r) => [r, onLoop])) as never });

  getDb().prepare(`INSERT INTO tasks (id, seq, title, description, state, created_at, updated_at) VALUES ('T-1', 1, ?, ?, 'queued', 0, 0)`)
    .run('Add mul', 'Add a mul(a, b) function next to add in src/math.js, exported the same way, with a test for it in test/math.test.js.');
  console.log(`provider: ${provider} | model: ${model} | repo: ${repo}`);
  startTask('T-1', 'smoke');
  const started = Date.now();
  while (!['awaiting_approval', 'needs_owner', 'failed'].includes(getTask('T-1')!.state) || activeRunIds().length > 0) {
    if (Date.now() - started > 30 * 60_000) { console.error('the task did not come to rest in 30 minutes'); return 2; }
    await new Promise((r) => setTimeout(r, 1000));
  }
  const task = getTask('T-1')!;
  const note = String(JSON.parse(task.metadata_json ?? '{}').note ?? '');
  line(task.state === 'awaiting_approval', 'the task reached the owner\'s approval', `${task.state}: ${note}`);
  const [round] = getRounds('T-1');
  line(round?.checks.some((c) => c.name === 'test' && c.status === 'passed') ?? false, 'core\'s own test check passed', JSON.stringify(round?.checks.map((c) => [c.name, c.status])));

  const runs = getDb().prepare('SELECT role, engine, model, state, log_path, input_tokens, output_tokens FROM runs WHERE task_id = ? ORDER BY started_at').all('T-1') as Array<Record<string, any>>;
  for (const r of runs) {
    line(r.engine === 'loop' && r.model === model && r.state === 'completed', `${r.role}: on the loop with ${model}`, `${r.engine} ${r.model} ${r.state} · ${r.input_tokens ?? 0} in / ${r.output_tokens ?? 0} out tokens`);
    const log = fs.existsSync(r.log_path) ? fs.readFileSync(r.log_path, 'utf8') : '';
    line(!log.includes(key), `${r.role}: the key is in no log`);
    const asked = new Set<string>();
    const answered = new Set<string>();
    for (const l of log.split('\n')) {
      let e: any;
      try { e = JSON.parse(l); } catch { continue; }
      for (const c of e?.message?.content ?? []) {
        if (c.type === 'tool_use') asked.add(c.id);
        if (c.type === 'tool_result') answered.add(c.tool_use_id);
      }
    }
    line([...asked].every((id) => answered.has(id)), `${r.role}: core answered every tool call it asked for`, `${asked.size} calls`);
  }
  line(roles.every((role) => runs.some((r) => r.role === role)), 'every agent of the task ran', runs.map((r) => r.role).join(', '));
  line(sh(origin, 'for-each-ref', '--format=%(refname)') === 'refs/heads/main', 'nothing was pushed (that waits for the approval)');
  line(!fs.existsSync(claudeCalls), 'Claude Code was never started in its place');
  console.log(failures === 0 ? `\n${provider} works end to end.` : `\n${failures} check(s) FAILED.`);
  return failures === 0 ? 0 : 1;
}

main()
  .catch((err) => { console.error(err); return 2; })
  .then((code) => {
    stopFollowing();
    // The scratch state folder holds the copied key: it goes with everything else.
    fs.rmSync(root, { recursive: true, force: true });
    process.exit(code);
  });
