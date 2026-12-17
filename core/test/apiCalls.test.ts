// Links between projects read from their code: the API paths one holds, matched to the routes
// another exposes, and what that tells an agent about to change a route.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const tmp = path.join(os.tmpdir(), `fryday-calls-${randomBytes(4).toString('hex')}`);
fs.mkdirSync(tmp, { recursive: true });
process.env.FRYDAY_HOME = tmp;
process.env.FRYDAY_DB = path.join(tmp, 'test.db');
process.env.FRYDAY_INDEX_DB = path.join(tmp, 'index.db');
process.env.FRYDAY_INDEX = 'off';
process.env.FRYDAY_CORE_SECRET = 'test-secret-not-a-real-credential';

import { initDb } from '../src/db/db';
import { saveProject } from '../src/registry/registry';
import { apiPathsIn, matchApiCalls, normalisePath, RouteIndex } from '../src/knowledge/apiCalls';
import { expressRoutes, objectRoutes, pythonRoutes, type Route } from '../src/knowledge/scan';
import { contractsOf, deleteEdge, endpointNode, projectNode, refreshProject, serviceLinks } from '../src/knowledge/graph';
import { contractNote, neighbours } from '../src/knowledge/digest';

before(() => initDb(process.env.FRYDAY_DB!));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const route = (method: string, p: string, file = 'src/routes.js'): Route => ({ method, path: p, file });
const called = (...paths: string[]) => paths.map((p) => ({ path: p, files: ['src/api.ts'] }));

test('API paths are found wherever they stand, in one form; imports, files and addresses alone are not', () => {
  const text = `
    import x from './lib/price'; import y from '@/lib/price'; import z from 'src/app/price';
    const E = { OFFERS: '/api/v1/loans/offers', LEAD: "api/v1/leads/", LOGO: '/static/img/logo.png' };
    fetch(\`\${BASE}/api/v2/users/\${id}/cards?page=\${p}\`); axios.get('https://api.acme.test/api/v1/score/latest');
    const type = 'application/json'; const root = '/api/v1'; const page = '/login';`;
  assert.deepEqual(apiPathsIn(text).sort(), ['/api/v1/leads', '/api/v1/leads/*', '/api/v1/loans/offers', '/api/v1/score/latest', '/api/v2/users/*/cards']);
  assert.equal(normalisePath('/users/:id/cards'), '/users/*/cards');
  assert.equal(normalisePath('/orders/[id]'), '/orders/*');
  assert.deepEqual(apiPathsIn('@GET("api/v1/grid/list") fun grid(): Call<Grid>'), ['/api/v1/grid/list'], 'a phone app calls too');
});

test('routes are read from Fastify objects, FastAPI and Flask; a web app calling api.get() exposes nothing', () => {
  const fastify = `const routes = [{ method: 'POST', url: '/api/v2/loans', schema: { body: {} }, handler: c.create },
    { method: 'GET', url: '/api/v2/loans/:id', handler: c.get }];
    request({ method: 'POST', url: '/api/v9/elsewhere', data });`;
  assert.deepEqual(objectRoutes('r.js', fastify).map((r) => `${r.method} ${r.path}`), ['POST /api/v2/loans', 'GET /api/v2/loans/:id']);
  assert.deepEqual(pythonRoutes('r.py', 'router = APIRouter(prefix="/v1/chat")\n@router.post("/ask")\nasync def ask(): ...').map((r) => `${r.method} ${r.path}`), ['POST /v1/chat/ask']);
  assert.deepEqual(expressRoutes('api.ts', "api.get('/api/v1/agents')", false), []);
  assert.equal(expressRoutes('r.js', "router.get('/agents', h)", false).length, 1);
});

test('a path is matched to who exposes it: literal before parameter, the addressed project when two share it, never a coin toss', () => {
  const index = new RouteIndex([
    { id: 'users', routes: [route('GET', '/api/v1/users/:id'), route('GET', '/api/v1/users/me')] },
    { id: 'gateway', routes: [route('POST', '/api/v1/loan/apply')] },
    { id: 'loans', routes: [route('POST', '/api/v1/loan/apply'), route('GET', '/health/status')] },
    { id: 'web', routes: [route('POST', '/api/v1/guru/chat', 'src/app/api/v1/guru/chat/route.ts')] },
  ]);
  const match = (paths: string[], linked: string[] = [], routes: Route[] = []) =>
    matchApiCalls({ id: 'me', routes, apiPaths: called(...paths) }, index, new Set(linked)).map((m) => `${m.projectId} ${m.route.path} ${m.confidence}`);
  assert.deepEqual(match(['/api/v1/users/me']), ['users /api/v1/users/me 1']);
  assert.deepEqual(match(['/api/v1/users/*']), ['users /api/v1/users/:id 0.6'], 'one telling word is a guess');
  assert.deepEqual(match(['/api/v1/loan/apply']), [], 'two expose it and nothing says which');
  assert.deepEqual(match(['/api/v1/loan/apply'], ['loans']), ['loans /api/v1/loan/apply 1']);
  assert.deepEqual(match(['/api/v1/loan/apply'], ['loans'], [route('POST', '/api/v1/loan/apply')]), ['loans /api/v1/loan/apply 1'], 'a gateway passing the same path on');
  assert.deepEqual(match(['/health/status']), [], 'not written as an API address');
  assert.deepEqual(match(['/api/v1/guru/chat']), [], "a web app's own server route is not called by others");
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, '-c', 'core.hooksPath=/dev/null', '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

function project(id: string, files: Record<string, string>): void {
  const dir = path.join(tmp, id);
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); }
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'base');
  saveProject({ id, name: id, localPath: dir, prodBranch: 'main', verified: true });
}

test('the graph links projects by routes, says who depends on a file, and keeps what the owner removed', async () => {
  project('phone', { 'app/Api.kt': 'interface Api {\n  @GET("api/v1/cards/offers")\n  fun offers()\n}\n' });
  project('portal', { 'src/api.ts': "export const OFFERS = '/api/v1/cards/offers';\n" });
  project('backend', { 'package.json': '{"name":"backend","dependencies":{"express":"4"}}', 'src/cards.js': "router.get('/api/v1/cards/offers', h);\nrouter.get('/api/v1/cards/limits', h);\n" });
  // The callers are read before anyone exposes the route: the link appears when the other side is known.
  for (const id of ['phone', 'portal', 'backend']) await refreshProject(id);

  const link = serviceLinks().find((l) => l.from === projectNode('phone') && l.to === projectNode('backend'))!;
  assert.equal(link.confidence, 1, 'seen in code');
  assert.deepEqual(link.via.map((v) => [v.label, v.files]), [['GET /api/v1/cards/offers', ['app/Api.kt']]]);
  assert.deepEqual(contractsOf('backend').map((c) => [c.route, c.file, c.callers.map((x) => x.projectId).sort()]), [['GET /api/v1/cards/offers', 'src/cards.js', ['phone', 'portal']]]);

  const note = contractNote('backend', ['src/cards.js']);
  assert.match(note, /GET \/api\/v1\/cards\/offers in src\/cards\.js: called by (phone, portal|portal, phone)/);
  assert.doesNotMatch(note, /Api\.kt|src\/api\.ts/, "another project's files are not named in a prompt");
  assert.equal(contractNote('backend', ['README.md']), '');
  assert.match(neighbours('backend'), /1 route of this project is called by other projects/);

  deleteEdge(projectNode('portal'), endpointNode('backend', 'GET', '/api/v1/cards/offers'), 'calls');
  for (const id of ['portal', 'backend']) await refreshProject(id, { force: true });
  assert.deepEqual(contractsOf('backend')[0]!.callers.map((c) => c.projectId), ['phone'], 'a rescan does not bring a removed link back');
});
