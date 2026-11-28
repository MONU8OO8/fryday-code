// What FryDay sends to OpenAI, Gemini and xAI, checked against a local stand-in: only function
// tools (never a provider-side tool no guard could see), the key only in its header, the
// history replayed as each API requires, and failures mapped to what the pipeline understands.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.FRYDAY_TEST = '1';

import { startStubLlm, type StubLlm } from './fixtures/stub-llm';
import { providerFor } from '../src/runner/loop/providers';
import { ProviderError, type ProviderId } from '../src/runner/loop/providers/types';
import { baseUrlFor, safeText } from '../src/runner/loop/providers/http';

const KEY = 'sk-test-0123456789abcdef-not-real';
let stub: StubLlm;
before(async () => { stub = await startStubLlm(); });
after(() => stub.close());

const tools = [
  { name: 'Read', description: 'read a file', parameters: { type: 'object', properties: { file_path: { type: 'string' } }, required: ['file_path'], additionalProperties: false } },
  { name: 'StructuredOutput', description: 'the answer', parameters: { type: 'object', properties: { verdict: { type: 'string', enum: ['pass', 'fail'] } }, required: ['verdict'] } },
];
const base = (id: ProviderId) => (id === 'gemini' ? `${stub.url}/v1beta` : `${stub.url}/v1`);
const start = (id: ProviderId) => providerFor(id, { key: KEY, model: 'm-1', maxOutputTokens: 4000, baseUrl: base(id) }).start('You are the Builder.', 'Do the task.', tools);

const toolNamesSent = (id: ProviderId, body: any): string[] =>
  id === 'openai' ? body.tools.map((t: any) => `${t.type}:${t.name}`)
    : id === 'xai' ? body.tools.map((t: any) => `${t.type}:${t.function.name}`)
    : body.tools.flatMap((t: any) => Object.keys(t).map((k) => (k === 'functionDeclarations' ? t[k].map((d: any) => `function:${d.name}`) : [`OTHER:${k}`])).flat());

for (const id of ['openai', 'xai', 'gemini'] as const) {
  test(`${id}: one tool round trip — only function tools, the key only in its header, history replayed`, async () => {
    stub.script([{ calls: [{ name: 'Read', args: { file_path: 'a.js' } }], usage: { input: 1000, output: 50, cached: 400 } }, { text: 'All done.' }]);
    const conv = start(id);
    const t1 = await conv.next();
    assert.equal(t1.stop, 'tool');
    assert.equal(t1.calls[0]!.name, 'Read');
    assert.deepEqual(typeof t1.calls[0]!.args === 'string' ? JSON.parse(t1.calls[0]!.args) : t1.calls[0]!.args, { file_path: 'a.js' });
    assert.deepEqual(t1.usage, { input: 600, output: 50, cacheRead: 400 }, 'cached tokens are reported apart and not counted twice');
    conv.addResults([{ callId: t1.calls[0]!.id, name: 'Read', content: '1\tconst a = 1;', isError: false }]);
    const t2 = await conv.next();
    assert.equal(t2.stop, 'end');
    assert.equal(t2.text, 'All done.');

    const [r1, r2] = stub.requests;
    assert.deepEqual(toolNamesSent(id, r1!.body), ['function:Read', 'function:StructuredOutput'], 'no provider-side tool is ever sent');
    for (const r of stub.requests) {
      assert.equal(r.path.includes(KEY), false, 'the key is never in the address');
      assert.equal(JSON.stringify(r.body).includes(KEY), false, 'nor in the body');
    }
    if (id === 'gemini') assert.equal(r1!.headers['x-goog-api-key'], KEY);
    else assert.equal(r1!.headers['authorization'], `Bearer ${KEY}`);

    const second = JSON.stringify(r2!.body);
    assert.match(second, /const a = 1;/, 'the tool result went back');
    if (id === 'openai') {
      assert.equal(r1!.body.store, false);
      assert.ok(r2!.body.input.some((i: any) => i.type === 'reasoning' && i.encrypted_content), 'reasoning items are replayed unchanged');
      assert.ok(r2!.body.input.some((i: any) => i.type === 'function_call_output' && i.call_id === t1.calls[0]!.id));
    }
    if (id === 'gemini') {
      const model = r2!.body.contents.find((c: any) => c.role === 'model');
      assert.equal(model.parts[0].thoughtSignature, `sig-${t1.calls[0]!.id}`, 'thought signatures come back unchanged');
      assert.equal(r1!.body.tools[0].functionDeclarations[0].parameters.type, 'OBJECT');
      assert.equal('additionalProperties' in r1!.body.tools[0].functionDeclarations[0].parameters, false);
    }
    if (id === 'xai') {
      assert.ok(r2!.body.messages.some((m: any) => m.role === 'tool' && m.tool_call_id === t1.calls[0]!.id));
      assert.equal('search_parameters' in r1!.body, false, 'no server-side search is ever asked for');
    }
  });

  test(`${id}: a structured answer can be forced`, async () => {
    stub.script([{ calls: [{ name: 'StructuredOutput', args: { verdict: 'pass' } }] }]);
    await start(id).next({ force: 'StructuredOutput' });
    const body = stub.requests[0]!.body;
    if (id === 'openai') assert.deepEqual(body.tool_choice, { type: 'function', name: 'StructuredOutput' });
    if (id === 'xai') assert.deepEqual(body.tool_choice, { type: 'function', function: { name: 'StructuredOutput' } });
    if (id === 'gemini') assert.deepEqual(body.toolConfig.functionCallingConfig, { mode: 'ANY', allowedFunctionNames: ['StructuredOutput'] });
  });
}

test('failures become what the pipeline understands; a key never shows in the text', async () => {
  const kinds = async (steps: Parameters<StubLlm['script']>[0]) => {
    stub.script(steps);
    try { await start('openai').next(); return 'ok'; } catch (err) { return err instanceof ProviderError ? `${err.kind}: ${err.message}` : String(err); }
  };
  assert.match(await kinds([{ status: 503 }]), /^busy: API Error: 503 provider_busy/);
  assert.match(await kinds([{ status: 429, headers: { 'retry-after': '1' } }, { text: 'fine' }]), /^ok$/, 'one short wait when the provider names one');
  assert.match(await kinds([{ status: 429, headers: { 'retry-after': '1' } }, { status: 429 }]), /^busy: /, 'then it is busy');
  assert.match(await kinds([{ status: 401, errorBody: `{"error":{"message":"bad key ${KEY}"}}` }]), /^key: API Error: 401/);
  assert.doesNotMatch(await kinds([{ status: 401, errorBody: `{"error":{"message":"bad key ${KEY}"}}` }]), new RegExp(KEY));
  assert.match(await kinds([{ status: 429, errorBody: '{"error":{"code":"insufficient_quota"}}' }]), /^quota: API Error: the account is out of credit/, 'no retry for an empty account');
  assert.match(await kinds([{ status: 400 }]), /^bad_request: /);
  assert.match(await kinds([{ status: 302, headers: { location: 'http://127.0.0.1:9/elsewhere' } }]), /^busy: .*provider_busy/, 'a redirect is never followed');
  assert.equal(safeText(`token sk-abcdefghijklmnop and AIza${'x'.repeat(30)}`), 'token [key] and [key]');
});

test('the provider address is fixed: a stub is allowed only on 127.0.0.1 in a test', () => {
  assert.equal(baseUrlFor('https://api.openai.com/v1', undefined), 'https://api.openai.com/v1');
  assert.throws(() => baseUrlFor('https://api.openai.com/v1', 'https://evil.example/v1'), /only allowed for a local test stub/);
  assert.throws(() => baseUrlFor('https://api.openai.com/v1', 'http://localhost:1234/v1'), /only allowed/);
  process.env.FRYDAY_TEST = '0';
  try {
    assert.throws(() => baseUrlFor('https://api.openai.com/v1', 'http://127.0.0.1:1234/v1'), /only allowed/, 'not outside tests');
  } finally {
    process.env.FRYDAY_TEST = '1';
  }
});
