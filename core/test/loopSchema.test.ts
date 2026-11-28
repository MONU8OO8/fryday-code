// The loop checks a structured answer itself before core reads it, against the same schemas
// Claude Code is given; and a provider only ever sees safe aliases of the run's tool names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schemaProblems } from '../src/runner/loop/schema';
import { ToolNames } from '../src/runner/loop/names';
import { PLAN_SCHEMA, VERDICT_SCHEMA } from '../src/pipeline/review';
import { VERIFY_SCHEMA } from '../src/verify/report';
import { TRIAGE_SCHEMA, BRIEF_SCHEMA } from '../src/pipeline/brief';
import { LEAD_SCHEMA } from '../src/pipeline/lead';
import { RETRO_SCHEMA } from '../src/learning/retro';

const plan = { summary: 's', approach: 'a', flow: [{ step: 'x', detail: 'y' }], files: ['a.js'], criteria: ['c'], testPlan: ['t'], risks: [], questions: [] };

test('a valid plan passes; a wrong one says exactly where', () => {
  assert.deepEqual(schemaProblems(plan, PLAN_SCHEMA as never), []);
  const bad = { ...plan, criteria: 'one', extra: true } as Record<string, unknown>;
  delete bad['summary'];
  const problems = schemaProblems(bad, PLAN_SCHEMA as never);
  assert.ok(problems.includes('$.summary: missing'), problems.join('; '));
  assert.ok(problems.some((p) => p.startsWith('$.criteria: should be array')));
  assert.ok(problems.includes('$.extra: not allowed'));
  assert.match(schemaProblems('text', PLAN_SCHEMA as never)[0]!, /should be object/);
});

test('enums and nested items are checked in every role schema', () => {
  const verdict = { verdict: 'maybe', summary: 's', criteria: [{ criterion: 'c', met: 'yes', evidence: 'e' }], issues: [] };
  const problems = schemaProblems(verdict, VERDICT_SCHEMA as never);
  assert.ok(problems.some((p) => p.startsWith('$.verdict: should be one of')), problems.join('; '));
  assert.ok(problems.some((p) => p.startsWith('$.criteria[0].met: should be boolean')), problems.join('; '));
  for (const s of [VERIFY_SCHEMA, TRIAGE_SCHEMA, BRIEF_SCHEMA, LEAD_SCHEMA, RETRO_SCHEMA]) {
    assert.ok(schemaProblems({}, s as never).some((p) => p.endsWith(': missing')), 'an empty answer is never accepted');
  }
});

test('tool names: safe ones stay, others get a stable alias, an unknown alias is no tool', () => {
  const long = `mcp__${'warehouse'.repeat(6)}__run.query`;
  const names = new ToolNames(['Read', 'Bash', 'mcp__fryday_browser__browser_navigate', 'mcp__db__run.query', long]);
  assert.equal(names.alias('Read'), 'Read');
  assert.equal(names.alias('mcp__fryday_browser__browser_navigate'), 'mcp__fryday_browser__browser_navigate');
  const dotted = names.alias('mcp__db__run.query');
  assert.match(dotted, /^[a-zA-Z0-9_-]{1,64}$/);
  assert.equal(names.full(dotted), 'mcp__db__run.query');
  const a = names.alias(long);
  assert.ok(a.length <= 64 && /^[a-zA-Z0-9_-]+$/.test(a));
  assert.equal(names.full(a), long);
  assert.equal(names.full('mcp__db__run_query_other'), null);
  assert.equal(names.full('Write'), null, 'a tool that was not offered is not a tool of this run');
});
