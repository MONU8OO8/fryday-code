// FryDay's own agent loop carries out tool calls itself (runner/loop/runTool.ts). These are the
// escapes the guard tests already cover, replayed two ways: through runTool (the guard decides
// first) and straight at each executor (each one must hold on its own, as a second line).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fryday-loop-')));
process.env.FRYDAY_HOME = home;
process.env.FRYDAY_CORE_SECRET = 'test-secret-not-a-real-credential';

import { runTool, type LoopToolContext } from '../src/runner/loop/runTool';
import { readFile, writeFile, editFile, ToolError } from '../src/runner/loop/tools/files';
import { bash, grep, glob } from '../src/runner/loop/tools/shell';
import { buildPolicy } from '../src/guard/runGuard';

const skip = !['darwin', 'linux'].includes(process.platform);
const ws = path.join(home, 'worktrees', 'T-1');
const outside = path.join(home, 'outside');
const scratch = path.join(home, 'scratch');
const KEY_CANARY = `sk-canary-${randomBytes(6).toString('hex')}`;

const ctx = (role: 'coder' | 'api_tester' | 'planner' = 'coder', over: Partial<LoopToolContext> = {}): LoopToolContext => ({
  policy: buildPolicy({ runId: 'r1', role, workspacePath: ws, runsDir: path.join(home, 'runs'), structuredOutput: false }),
  workspace: ws, scratchRoot: scratch, readOnly: role === 'api_tester', mcp: null, searchTimeoutMs: 4000, ...over,
});

before(() => {
  fs.mkdirSync(path.join(ws, 'src'), { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  fs.mkdirSync(scratch, { recursive: true });
  fs.mkdirSync(path.join(home, 'keys'), { recursive: true });
  fs.writeFileSync(path.join(home, 'keys', 'openai.key'), KEY_CANARY, { mode: 0o600 });
  fs.writeFileSync(path.join(ws, 'src', 'a.js'), 'const TOKEN_NAME = 1;\nexports.add = (a, b) => a + b;\n');
  fs.writeFileSync(path.join(ws, '.env'), 'TOKEN_NAME=super-secret\n');
  fs.writeFileSync(path.join(ws, 'slow.txt'), `${'a'.repeat(40)}!\n`);
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'TOKEN_NAME outside the workspace\n');
  fs.symlinkSync(outside, path.join(ws, 'linked'));
  fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(ws, 'src', 'alias.txt'));
});
after(() => fs.rmSync(home, { recursive: true, force: true }));

test('through the choke point: the guard refuses before anything runs', async () => {
  const c = ctx();
  for (const [tool, input, why] of [
    ['Read', { file_path: '/etc/passwd' }, /outside this task's workspace/],
    ['Read', { file_path: '.env' }, /secrets file/],
    ['Read', { file_path: 'linked/secret.txt' }, /outside this task's workspace/],
    ['Write', { file_path: '.git/config', content: 'x' }, /protected/],
    ['Write', { file_path: '../escape.txt', content: 'x' }, /outside/],
    ['Bash', { command: 'curl https://example.com' }, /curl/],
    ['Bash', { command: 'git push origin main' }, /git/],
    ['Glob', { pattern: '../*' }, /outside/],
    ['mcp__fryday_service__request', { path: '/' }, /not available/],
    ['WebFetch', { url: 'https://example.com' }, /not available/],
  ] as const) {
    const r = await runTool(c, tool, input);
    assert.equal(r.isError, true, `${tool} ${JSON.stringify(input)}`);
    assert.match(r.content, /^Refused by FryDay's guard: /);
    assert.match(r.content, why);
  }
  assert.equal(fs.existsSync(path.join(home, 'worktrees', 'escape.txt')), false);
  for (const bad of [null, 'a string', [1, 2]]) assert.match((await runTool(c, 'Read', bad)).content, /JSON object/);
  const planner = ctx('planner');
  assert.match((await runTool(planner, 'Write', { file_path: 'src/x.js', content: 'x' })).content, /not available to the planner/);
});

test('the file tools hold on their own: outside, through a link, secrets, protected paths', () => {
  const roots = [ws];
  assert.throws(() => readFile({ file_path: path.join(outside, 'secret.txt') }, roots, ws), ToolError);
  assert.throws(() => readFile({ file_path: 'src/alias.txt' }, roots, ws), /outside/, 'a link to a file outside is followed only to be refused');
  assert.throws(() => readFile({ file_path: '.env' }, roots, ws), /secrets file/);
  assert.throws(() => writeFile({ file_path: 'linked/new.txt', content: 'x' }, roots, ws), /outside/, 'writing through a linked folder');
  assert.throws(() => writeFile({ file_path: 'src/alias.txt', content: 'x' }, roots, ws), /outside/, 'writing through a linked file');
  assert.throws(() => writeFile({ file_path: '.git/hooks/pre-commit', content: 'x' }, roots, ws), /protected/);
  assert.equal(fs.readFileSync(path.join(outside, 'secret.txt'), 'utf8'), 'TOKEN_NAME outside the workspace\n', 'nothing outside changed');

  assert.match(readFile({ file_path: 'src/a.js' }, roots, ws), /^ {5}1\tconst TOKEN_NAME = 1;/);
  assert.match(writeFile({ file_path: 'src/deep/new.js', content: 'ok\n' }, roots, ws), /Wrote src\/deep\/new\.js/);
  assert.match(editFile({ file_path: 'src/a.js', old_string: 'a + b', new_string: 'b + a' }, roots, ws), /Edited a\.js/);
  assert.throws(() => editFile({ file_path: 'src/a.js', old_string: 'nothing like this', new_string: 'x' }, roots, ws), /not found/);
  assert.equal(fs.readdirSync(path.join(ws, 'src')).some((n) => n.startsWith('.fryday-write-')), false, 'no temp file left behind');
});

test('search: no secrets file, no link followed, nothing outside, a runaway pattern is stopped', { skip }, async () => {
  const c = ctx();
  const files = await grep({ pattern: 'TOKEN_NAME' }, c);
  assert.equal(files, 'src/a.js', 'not .env, not the file behind the link');
  assert.match(await grep({ pattern: 'add', output_mode: 'content' }, c), /^src\/a\.js:2:exports\.add/);
  assert.match(await glob({ pattern: '**/*.js' }, c), /src\/a\.js/);
  assert.doesNotMatch(await glob({ pattern: '**/*' }, c), /\.env|secret\.txt/);
  await assert.rejects(glob({ pattern: '*', path: '..' }, c), /outside/);
  await assert.rejects(grep({ pattern: '(a+)+$', path: 'slow.txt' }, c), /was stopped/, 'catastrophic backtracking ends at the time limit');
});

test('the shell: no network, no FryDay state, the App tester cannot write, nothing left running', { skip }, async () => {
  const c = ctx();
  const net = await bash({ command: `node -e "require('net').connect(80,'1.1.1.1').on('connect',()=>console.log('CONNECTED')).on('error',e=>console.log('blocked',e.code))"`, timeout: 15_000 }, c);
  assert.doesNotMatch(net, /CONNECTED/, net);
  const key = await bash({ command: `cat ${JSON.stringify(path.join(home, 'keys', 'openai.key'))}; ls ${JSON.stringify(home)}` }, c);
  assert.doesNotMatch(key, new RegExp(KEY_CANARY), 'the key file is not readable from the shell');
  assert.match(key, /cat: .*openai\.key: (Operation not permitted|Permission denied)/);
  assert.match(key, /ls: .*(Operation not permitted|Permission denied)/, 'nor is the state folder listed');

  const ro = await bash({ command: 'echo changed > written.txt; echo done' }, ctx('api_tester'));
  assert.equal(fs.existsSync(path.join(ws, 'written.txt')), false, ro);

  await bash({ command: '(sleep 2; touch late.txt) > /dev/null 2>&1 & echo started' }, c);
  await new Promise((r) => setTimeout(r, 3500));
  assert.equal(fs.existsSync(path.join(ws, 'late.txt')), false, 'a background job is killed when the command ends');
});

test("another process's environment cannot be read from the shell (a key there would leak)", { skip }, async () => {
  const canary = `env-canary-${randomBytes(6).toString('hex')}`;
  process.env['FRYDAY_ENV_CANARY'] = canary;
  try {
    const flags = process.platform === 'darwin' ? '-A -E -ww -o command' : '-A -e -ww -o command';
    const out = await bash({ command: `ps ${flags} 2>&1 | grep -c ${canary} || true; ps eww ${process.pid} 2>&1 | tail -1` }, ctx());
    assert.doesNotMatch(out.split('\n').slice(1).join('\n'), new RegExp(`${canary}`), `the parent's environment showed up:\n${out}`);
  } finally {
    delete process.env['FRYDAY_ENV_CANARY'];
  }
});
