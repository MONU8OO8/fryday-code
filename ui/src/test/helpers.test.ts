// The UI's pure helpers: the live-sync table, errors, the agent list, navigation and the graph layout.
import { describe, expect, it } from 'vitest';
import { STALE_AFTER } from '../data/liveSync';
import { keys } from '../data/keys';
import { ApiError, errorText } from '../data/apiError';
import { actorLook, fmtTokens, look, parseTokens, AGENTS } from '../agents';
import { NAV, isUnder } from '../shell/nav';
import { layout } from '../features/graph/graphLayout';

describe('live sync', () => {
  it("a task's events make that task and the board stale, and nothing of another task", () => {
    const stale = STALE_AFTER['task_updated']!({ type: 'task_updated', taskId: 'T-7' });
    expect(stale).toEqual([keys.overviewAll, keys.taskAll('T-7')]);
    expect(STALE_AFTER['task_created']!({ type: 'task_created', task: { id: 'T-8' } })).toEqual([keys.overviewAll]);
  });
  it('a task id inside the task object counts too', () => {
    expect(STALE_AFTER['task_updated']!({ type: 'task_updated', task: { id: 'T-9' } })).toContainEqual(keys.taskAll('T-9'));
  });
  it('a screenshot refreshes the chat and the evidence of its task only', () => {
    expect(STALE_AFTER['verify_shot']!({ type: 'verify_shot', taskId: 'T-2' })).toEqual([keys.story('T-2'), keys.evidence('T-2')]);
  });
  it('setup changes refresh their own pages', () => {
    expect(STALE_AFTER['projects_updated']!({})).toEqual([keys.projects, keys.graph]);
    expect(STALE_AFTER['settings_updated']!({})).toEqual([keys.settings]);
  });
});

describe('errors', () => {
  it("core's error shape becomes an ApiError with its sentence and code", () => {
    const e = ApiError.fromBody(409, JSON.stringify({ error: 'This task has already ended', code: 'conflict' }));
    expect([e.status, e.code, e.message]).toEqual([409, 'conflict', 'This task has already ended']);
    expect(errorText(e)).toBe('This task has already ended');
  });
  it('a body that is not JSON is kept, shortened, as the message', () => {
    expect(ApiError.fromBody(502, '<html>Bad gateway</html>').message).toBe('<html>Bad gateway</html>');
    expect(ApiError.fromBody(500, '').message).toBe('The request failed (500)');
  });
});

describe('the agent list', () => {
  it("core's other name for the Checker maps to it, and an unknown role still has a look", () => {
    expect(look('tester')).toBe(AGENTS.reviewer);
    expect(look('mystery').name).toBe('mystery');
  });
  it('colours are theme variables, so they follow light and dark', () => {
    expect(look('coder').color).toBe('rgb(var(--agent-coder))');
    expect(look('coder').tint).toBe('rgb(var(--agent-coder) / 0.14)');
  });
  it('chat actors map to the same agents, and the chat calls the Lead FryDay', () => {
    expect(actorLook('builder').name).toBe('Builder');
    expect(actorLook('page_tester')).toBe(AGENTS.ui_tester);
    expect(actorLook('fryday').name).toBe('FryDay');
  });
  it('token counts read short and parse back', () => {
    expect(fmtTokens(950)).toBe('950');
    expect(fmtTokens(12_345)).toBe('12.3k');
    expect(fmtTokens(1_500_000)).toBe('1.5M');
    expect(parseTokens('1.5M')).toBe(1_500_000);
    expect(parseTokens('250,000')).toBe(250_000);
    expect(parseTokens('lots')).toBeNull();
  });
});

describe('navigation', () => {
  const board = NAV.find((n) => n.to === '/board')!;
  it('a task opened from the board keeps Board marked', () => {
    expect(isUnder(board, '/board')).toBe(true);
    expect(isUnder(board, '/home/T-3')).toBe(true);
    expect(isUnder(board, '/boardroom')).toBe(false);
  });
  it('the phone shows four tabs and the rest under More', () => {
    expect(NAV.filter((n) => n.phone === 'tab').map((n) => n.label)).toEqual(['Board', 'Agents', 'Graph', 'History']);
  });
});

describe('graph layout', () => {
  it('callers sit above what they call, and outside services at the bottom', () => {
    const nodes = [
      { id: 'web', kind: 'project', label: 'web' }, { id: 'api', kind: 'project', label: 'api' },
      { id: 'stripe', kind: 'external_service', label: 'stripe' },
    ];
    const { pos } = layout(nodes, [{ from: 'web', to: 'api' }, { from: 'api', to: 'stripe' }]);
    expect(pos.get('web')!.y).toBeLessThan(pos.get('api')!.y);
    expect(pos.get('api')!.y).toBeLessThan(pos.get('stripe')!.y);
  });
  it('a wide layer wraps onto more rows', () => {
    const nodes = Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, kind: 'project', label: `s${i}` }));
    const { pos } = layout(nodes, []);
    expect(new Set([...pos.values()].map((p) => p.y)).size).toBe(2);
  });
  it('lines to nodes that are not drawn are dropped', () => {
    expect(layout([{ id: 'a', kind: 'project', label: 'a' }], [{ from: 'a', to: 'gone' }]).links).toEqual([]);
  });
});
