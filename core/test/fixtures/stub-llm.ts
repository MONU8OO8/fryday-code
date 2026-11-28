// A stand-in for OpenAI, Gemini and xAI on 127.0.0.1: it answers each request with the next
// scripted step, in that provider's own response shape, and records every request (address,
// headers, body) so tests can check exactly what FryDay sent. No real model, no network.
import http from 'node:http';

export interface StubStep {
  /** Tools the model "calls" this turn. */
  calls?: Array<{ name: string; args: unknown }>;
  text?: string;
  /** An HTTP error instead of an answer. */
  status?: number;
  headers?: Record<string, string>;
  errorBody?: string;
  usage?: { input: number; output: number; cached?: number };
}

export interface StubRequest { path: string; headers: http.IncomingHttpHeaders; body: any }

export interface StubLlm {
  url: string;
  requests: StubRequest[];
  script(steps: StubStep[]): void;
  close(): Promise<void>;
}

export async function startStubLlm(): Promise<StubLlm> {
  let steps: StubStep[] = [];
  const requests: StubRequest[] = [];
  let n = 0;
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      requests.push({ path: req.url ?? '', headers: req.headers, body });
      const step = steps.shift() ?? { text: 'done' };
      if (step.status) {
        res.writeHead(step.status, { 'content-type': 'application/json', ...step.headers });
        res.end(step.errorBody ?? JSON.stringify({ error: { message: 'stub error', type: 'stub' } }));
        return;
      }
      const u = step.usage ?? { input: 100, output: 20, cached: 0 };
      const calls = (step.calls ?? []).map((c) => ({ ...c, id: `call_${++n}` }));
      const path = req.url ?? '';
      let answer: unknown;
      if (path.endsWith('/responses')) {
        answer = {
          status: 'completed',
          output: [
            { type: 'reasoning', id: `rs_${n}`, summary: [], encrypted_content: `enc-${n}` },
            ...calls.map((c) => ({ type: 'function_call', id: `fc_${c.id}`, call_id: c.id, name: c.name, arguments: typeof c.args === 'string' ? c.args : JSON.stringify(c.args) })),
            ...(step.text ? [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: step.text }] }] : []),
          ],
          usage: { input_tokens: u.input, output_tokens: u.output, input_tokens_details: { cached_tokens: u.cached ?? 0 } },
        };
      } else if (path.endsWith('/chat/completions')) {
        answer = {
          choices: [{
            message: { role: 'assistant', content: step.text ?? null, ...(calls.length ? { tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: typeof c.args === 'string' ? c.args : JSON.stringify(c.args) } })) } : {}) },
            finish_reason: calls.length ? 'tool_calls' : 'stop',
          }],
          usage: { prompt_tokens: u.input, completion_tokens: u.output, prompt_tokens_details: { cached_tokens: u.cached ?? 0 } },
        };
      } else if (path.includes(':generateContent')) {
        answer = {
          candidates: [{
            content: { role: 'model', parts: [
              ...calls.map((c) => ({ functionCall: { id: c.id, name: c.name, args: typeof c.args === 'string' ? JSON.parse(c.args) : c.args }, thoughtSignature: `sig-${c.id}` })),
              ...(step.text ? [{ text: step.text }] : []),
            ] },
            finishReason: 'STOP',
          }],
          usageMetadata: { promptTokenCount: u.input, candidatesTokenCount: u.output, cachedContentTokenCount: u.cached ?? 0 },
        };
      } else {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end('{"error":{"message":"no such path"}}');
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(answer));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const port = (server.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    script(s) { steps = [...s]; requests.length = 0; },
    close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }),
  };
}
