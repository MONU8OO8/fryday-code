import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import clsx from 'clsx';
import { useCoreApi } from '../hooks/useSse';
import { Badge, Button, Card, PageHeader, Section, controlClass } from '../ui';
import { look, fmtTokens, parseTokens, countedTokens, modelName } from '../agents';
import { MODEL_HINT, type ProviderId, type ProviderView } from '../features/settings/providers';

/** Token limits are whole numbers of counted tokens (input + output + cache writes). */
interface RoleSettings { engine: 'claude' | 'cursor' | 'loop'; cursorModel: string; provider: ProviderId; apiModel: string; model: string; effort: string; tokenLimit: number; timeoutMinutes: number }
interface Settings {
  roles: Record<string, RoleSettings>;
  coderEscalation: { fromRound: number; model: string } | null;
  taskTokenLimit: number;
  maxRounds: number;
  stagingApprovals: 'once' | 'each_step';
  semanticSearch: boolean;
  recheckModel: string | null;
  autoBugs: { enabled: boolean; autoStart: boolean; dailyCap: number };
  maxAgents: number;
  installDomains: string[];
  alerts: { mac: boolean };
  providersAcrossProjects: ProviderId[];
}
interface SettingsPayload {
  settings: Settings;
  defaults: Settings;
  models: string[];
  efforts: string[];
  roles: string[];
  cursorRoles: string[];
  loopProviders: ProviderView[];
  modelOverride: string | null;
}
interface SystemInfo {
  version: string;
  home: string;
  platform: string;
  claudeBin: string;
  agentAuth: 'api_key' | 'cli_login';
}

const ROLE_LABEL: Record<string, { name: string; job: string }> = {
  fryday: { name: 'FryDay', job: 'answers you in chat' },
  analyst: { name: 'Understander', job: 'understands the task, finds the project and branch, asks what is unclear' },
  planner: { name: 'Planner', job: 'design and acceptance criteria' },
  coder: { name: 'Builder', job: 'writes the change' },
  tester: { name: 'Checker', job: 'checks the change against the criteria' },
  api_tester: { name: 'App tester', job: 'uses the running service through its API and reads granted data' },
  ui_tester: { name: 'Page tester', job: 'uses the pages in a browser and takes screenshots' },
  reflector: { name: 'Reflector', job: 'reads a finished task and proposes lessons for you to approve' },
  system: { name: 'System', job: 'small internal runs' },
};
interface RoleUsage { role: string; runs: number; budgetStops: number; inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number }

const cell = `${controlClass()} !w-auto px-2 py-1`;

/** How a limit is written in its box: "1.5M" when that is exact, else the whole number. */
const tokensText = (n: number) => (parseTokens(fmtTokens(n)) === n ? fmtTokens(n) : n.toLocaleString('en-US'));

/** A token count box: takes "1.5M", "400k" or a plain number, and saves a whole number on blur. */
function TokenInput({ value, label, onSave, onBad }: { value: number; label: string; onSave: (n: number) => void; onBad: (text: string) => void }) {
  return (
    <input
      aria-label={label} className={clsx(cell, '!w-24')} type="text" inputMode="decimal" placeholder="e.g. 400k"
      defaultValue={tokensText(value)} key={`${label}-${value}`}
      onBlur={(e) => {
        const text = e.target.value.trim();
        if (text === tokensText(value)) return;
        const n = parseTokens(text);
        if (n === null) { e.target.value = tokensText(value); onBad(text); return; }
        if (n !== value) onSave(n);
      }}
    />
  );
}

export default function SettingsView() {
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [week, setWeek] = useState<Record<string, RoleUsage>>({});
  /** Roles switched to the agent loop that have no model id yet: saved once the id is typed. */
  const [pendingLoop, setPendingLoop] = useState<Record<string, ProviderId>>({});
  const api = useCoreApi();

  useEffect(() => {
    api.get('/settings').then(setData).catch((err) => setError(String(err instanceof Error ? err.message : err)));
    api.get('/system').then(setInfo).catch(() => {});
    api.get('/usage/by-role?days=7').then((d) => setWeek(Object.fromEntries((d.roles ?? []).map((r: RoleUsage) => [r.role, r])))).catch(() => {});
  }, []);

  /** Save one change at once; show what the server now has. */
  const save = async (change: Partial<Settings> | { roles: Record<string, Partial<RoleSettings>> }, what: string) => {
    setError('');
    try {
      const res = await api.put('/settings', change);
      setData((d) => (d ? { ...d, settings: res.settings } : d));
      setSaved(`${what} saved`);
      window.setTimeout(() => setSaved(''), 2500);
    } catch (err) {
      let message = String(err instanceof Error ? err.message : err);
      try { message = JSON.parse(message).error ?? message; } catch { /* not JSON */ }
      setError(message);
    }
  };
  const badTokens = (text: string) => setError(`"${text}" is not a token count. Write it like 400k, 1.5M or 250000.`);
  const num = (value: string, min: number) => {
    const n = Number(value);
    return Number.isFinite(n) && n >= min ? n : null;
  };

  if (!data) return <div className="p-6 text-sm text-muted">{error || 'Loading…'}</div>;
  const s = data.settings;

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-6">
      <PageHeader title="Agents" subtitle="Which engine, model and limits each agent uses. The defaults work; change them when you know why."
        actions={(error || saved) && <span role={error ? 'alert' : 'status'} className={clsx('text-sm', error ? 'text-danger' : 'text-ok')}>{error || saved}</span>} />

      {data.modelOverride && (
        <div role="status" className="rounded-xl border border-warn/50 p-3 text-sm text-warn">
          FRYDAY_MODEL is set, so every agent runs on {modelName(data.modelOverride)} whatever is chosen below.
        </div>
      )}

      <Section title="Agents">
      <Card padding="none" className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th scope="col" className="p-3 font-medium">Agent</th>
              <th scope="col" className="p-3 font-medium">Engine</th>
              <th scope="col" className="p-3 font-medium">Model</th>
              <th scope="col" className="p-3 font-medium">Effort</th>
              <th scope="col" className="p-3 font-medium">Token limit per run</th>
              <th scope="col" className="p-3 font-medium">Time limit (min)</th>
              <th scope="col" className="p-3 font-medium">Last 7 days</th>
            </tr>
          </thead>
          <tbody>
            {data.roles.filter((r) => r !== 'system').map((role) => {
              const rs = s.roles[role]!;
              const label = ROLE_LABEL[role] ?? { name: role, job: '' };
              const set = (change: Partial<RoleSettings>) => save({ roles: { [role]: change } }, label.name);
              const pending = pendingLoop[role];
              const onLoop = rs.engine === 'loop' || pending !== undefined;
              const provider = pending ?? rs.provider;
              const unpend = () => setPendingLoop((m) => { const { [role]: _gone, ...rest } = m; return rest; });
              const chooseEngine = (engine: RoleSettings['engine']) => {
                if (engine === 'loop' && !rs.apiModel) { setPendingLoop((m) => ({ ...m, [role]: rs.provider })); return; }
                unpend();
                if (engine !== rs.engine) void set({ engine });
              };
              const chooseProvider = (p: ProviderId) => (pending !== undefined ? setPendingLoop((m) => ({ ...m, [role]: p })) : void set({ provider: p }));
              const chooseModel = (v: string) => {
                if (!v) return;
                if (pending !== undefined) { unpend(); void set({ engine: 'loop', provider, apiModel: v }); } else if (v !== rs.apiModel) void set({ apiModel: v });
              };
              return (
                <tr key={role} className="border-b border-line last:border-0">
                  <td className="p-3 align-top">
                    <div className="flex items-center gap-1.5 font-medium text-fg">
                      {(() => { const Icon = look(role).icon; return <Icon aria-hidden className="h-4 w-4" style={{ color: look(role).color }} />; })()}
                      {label.name}
                    </div>
                    <div className="max-w-[16rem] text-xs text-muted">{label.job}</div>
                    {role === 'fryday' && /opus|fable/.test(rs.model) && (
                      <div className="mt-1 max-w-[16rem] text-xs text-warn">It only reads the task's record and answers; a smaller model such as Haiku is usually enough and costs far less per message.</div>
                    )}
                  </td>
                  <td className="p-3 align-top">
                    <select aria-label={`${label.name} engine`} className={cell} value={onLoop ? 'loop' : rs.engine} onChange={(e) => chooseEngine(e.target.value as RoleSettings['engine'])}>
                      <option value="claude">Claude Code</option>
                      <option value="loop">Your API key (GPT, Gemini, Grok)</option>
                      {data.cursorRoles.includes(role) && <option value="cursor">Cursor CLI</option>}
                    </select>
                    {onLoop && (
                      <div className="mt-1" title="FryDay's own agent loop: the model only asks for a tool, and FryDay checks each request with the same guard Claude Code's hook uses before carrying it out. Its shell runs in the same sandbox.">
                        <Badge tone="ok">Same checks as Claude Code</Badge>
                      </div>
                    )}
                    {rs.engine === 'cursor' && (
                      <div className="mt-1" title="Cursor has no FryDay guard on each tool call. It reads a throwaway copy of the code, in ask mode, inside a sandbox around the whole program that reaches only Cursor's servers.">
                        <Badge tone="warn">Reduced isolation</Badge>
                      </div>
                    )}
                  </td>
                  {onLoop ? (
                    <>
                      <td className="p-3 align-top">
                        <div className="flex flex-col gap-1">
                          <select aria-label={`${label.name} provider`} className={clsx(cell, '!w-40')} value={provider} onChange={(e) => chooseProvider(e.target.value as ProviderId)}>
                            {data.loopProviders.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                          </select>
                          <input
                            aria-label={`${label.name} ${provider} model id`} className={clsx(cell, '!w-40 font-mono text-xs')} placeholder={MODEL_HINT[provider]}
                            defaultValue={pending !== undefined ? '' : rs.apiModel} key={`${role}-am-${provider}-${rs.apiModel}-${pending ?? ''}`}
                            onBlur={(e) => chooseModel(e.target.value.trim())}
                          />
                        </div>
                        {!data.loopProviders.find((p) => p.id === provider)?.keySet && (
                          <div className="mt-1 max-w-[11rem] text-xs text-warn">No key yet: add it on the Connections page.</div>
                        )}
                        {pending !== undefined && <div className="mt-1 max-w-[11rem] text-xs text-warn">Type the model id to switch; Check on the Connections page lists them.</div>}
                      </td>
                      <td className="p-3 align-top">
                        {provider === 'xai' ? <span className="text-muted">None</span> : (
                          <select aria-label={`${label.name} effort`} className={cell} value={rs.effort} onChange={(e) => set({ effort: e.target.value })}>
                            {data.efforts.map((e) => <option key={e} value={e}>{e}</option>)}
                          </select>
                        )}
                      </td>
                      <td className="p-3 align-top">
                        <TokenInput value={rs.tokenLimit} label={`${label.name} token limit per run`} onSave={(n) => void set({ tokenLimit: n })} onBad={badTokens} />
                      </td>
                    </>
                  ) : rs.engine === 'cursor' ? (
                    <>
                      <td className="p-3 align-top">
                        <input
                          aria-label={`${label.name} Cursor model`} className={clsx(cell, '!w-36')} defaultValue={rs.cursorModel} key={`${role}-cm-${rs.cursorModel}`}
                          onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== rs.cursorModel) void set({ cursorModel: v }); }}
                        />
                        <div className="mt-1 text-xs text-muted">A Cursor model name, or auto</div>
                      </td>
                      <td className="p-3 align-top text-muted">None</td>
                      <td className="p-3 align-top">
                        <TokenInput value={rs.tokenLimit} label={`${label.name} token limit per run`} onSave={(n) => void set({ tokenLimit: n })} onBad={badTokens} />
                        <div className="mt-1 text-xs text-muted" title="Cursor reports tokens only when it finishes, so its time limit is what stops it.">Uses your Cursor plan</div>
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="p-3 align-top">
                        <select aria-label={`${label.name} model`} className={cell} value={rs.model} onChange={(e) => set({ model: e.target.value })}>
                          {data.models.map((m) => <option key={m} value={m}>{modelName(m)}</option>)}
                        </select>
                      </td>
                      <td className="p-3 align-top">
                        <select aria-label={`${label.name} effort`} className={cell} value={rs.effort} onChange={(e) => set({ effort: e.target.value })}>
                          {data.efforts.map((e) => <option key={e} value={e}>{e}</option>)}
                        </select>
                      </td>
                      <td className="p-3 align-top">
                        <TokenInput value={rs.tokenLimit} label={`${label.name} token limit per run`} onSave={(n) => void set({ tokenLimit: n })} onBad={badTokens} />
                      </td>
                    </>
                  )}
                  <td className="p-3 align-top">
                    <input
                      aria-label={`${label.name} time limit in minutes`} className={clsx(cell, '!w-20')} type="number" min="1" step="1"
                      defaultValue={rs.timeoutMinutes} key={`${role}-t-${rs.timeoutMinutes}`}
                      onBlur={(e) => { const n = num(e.target.value, 1); if (n !== null && n !== rs.timeoutMinutes) void set({ timeoutMinutes: Math.round(n) }); }}
                    />
                  </td>
                  <td className="whitespace-nowrap p-3 align-top text-xs text-muted">
                    {week[role] ? (
                      <>
                        <div><span className="font-medium text-fg">{fmtTokens(countedTokens(week[role]!))} tokens</span> in {week[role]!.runs} run{week[role]!.runs === 1 ? '' : 's'}</div>
                        <div>{fmtTokens(countedTokens(week[role]!) / week[role]!.runs)} a run, {fmtTokens(week[role]!.cacheReadTokens)} reused</div>
                        {week[role]!.budgetStops > 0 && (
                          <div className="font-medium text-warn" title="These runs stopped at the token limit per run and asked you to continue. If that keeps happening, raise the limit.">
                            {week[role]!.budgetStops} hit the limit
                          </div>
                        )}
                      </>
                    ) : <span>No runs</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      </Section>

      <Section title="Your own API keys">
      <Card padding="none" className="text-sm">
        <div className="flex flex-wrap items-center gap-3 p-4">
          <span className="min-w-[14rem] flex-1 text-fg">Agents that read across your projects
            <span className="block text-xs text-muted">FryDay in chat and the Reflector can read text from several projects at once, so a project's own allowance cannot decide for them. Tick a provider only if every project may be sent to it. An agent set to a provider that is not ticked comes back to you; FryDay never uses Claude in its place.</span>
          </span>
          {data.loopProviders.map((p) => (
            <label key={p.id} className="flex items-center gap-1.5 text-xs text-muted">
              <input type="checkbox" className="h-4 w-4" checked={s.providersAcrossProjects.includes(p.id)}
                onChange={(e) => void save({ providersAcrossProjects: e.target.checked ? [...s.providersAcrossProjects, p.id] : s.providersAcrossProjects.filter((x) => x !== p.id) }, 'Across projects')} />{p.company}
            </label>
          ))}
        </div>
      </Card>
      </Section>

      <Section title="Tasks">
      <Card padding="none" className="divide-y divide-line text-sm">
        <label className="flex flex-wrap items-center gap-3 p-4">
          <span className="min-w-[14rem] flex-1 text-fg">Token budget per task <span className="block text-xs text-muted">When a task has used this many tokens, it pauses and asks you.</span></span>
          <TokenInput value={s.taskTokenLimit} label="Token budget per task" onSave={(n) => void save({ taskTokenLimit: n }, 'Task token budget')} onBad={badTokens} />
        </label>
        <label className="flex flex-wrap items-center gap-3 p-4">
          <span className="min-w-[14rem] flex-1 text-fg">Approvals on the way to staging
            <span className="block text-xs text-muted">One yes: your approval of a change also deploys it to the staging server and answers the pipeline's own staging prompt. Every step: the merge, the deploy and each prompt are asked one by one. Production is never deployed either way.</span>
          </span>
          <select className={clsx(cell, '!w-36')} value={s.stagingApprovals} aria-label="Approvals on the way to staging"
            onChange={(e) => void save({ stagingApprovals: e.target.value as Settings['stagingApprovals'] }, 'Approvals on the way to staging')}>
            <option value="once">One yes</option>
            <option value="each_step">Every step</option>
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-3 p-4">
          <span className="min-w-[14rem] flex-1 text-fg">Bugs the agents find
            <span className="block text-xs text-muted">A check that already fails on production, or a problem a tester sees that the task did not cause, becomes a bug card. Started by itself: the team picks it up when a slot is free. You still approve anything that is pushed.</span>
          </span>
          <label className="flex items-center gap-1.5 text-xs text-muted">
            <input type="checkbox" className="h-4 w-4" checked={s.autoBugs.enabled} onChange={(e) => void save({ autoBugs: { ...s.autoBugs, enabled: e.target.checked } }, 'Bugs')} />File them
          </label>
          <label className="flex items-center gap-1.5 text-xs text-muted">
            <input type="checkbox" className="h-4 w-4" disabled={!s.autoBugs.enabled} checked={s.autoBugs.autoStart} onChange={(e) => void save({ autoBugs: { ...s.autoBugs, autoStart: e.target.checked } }, 'Bugs')} />Start by itself
          </label>
          <label className="flex items-center gap-1.5 text-xs text-muted">At most
            <input className={clsx(cell, '!w-16')} type="number" min="1" max="50" step="1" disabled={!s.autoBugs.enabled} defaultValue={s.autoBugs.dailyCap} key={`bc-${s.autoBugs.dailyCap}`}
              onBlur={(e) => { const n = num(e.target.value, 1); if (n !== null && n !== s.autoBugs.dailyCap) void save({ autoBugs: { ...s.autoBugs, dailyCap: Math.round(n) } }, 'Bugs'); }} />a day
          </label>
        </div>
        <label className="flex flex-wrap items-center gap-3 p-4">
          <span className="min-w-[14rem] flex-1 text-fg">Search code by meaning
            <span className="block text-xs text-muted">FryDay finds the code a task is about and hands it to the agents, so they read less. On: by keyword and by meaning, with a small model that runs on this Mac (downloaded once, about 35 MB; no code leaves the Mac). Off: by keyword only.</span>
          </span>
          <input type="checkbox" className="h-4 w-4" checked={s.semanticSearch} aria-label="Search code by meaning"
            onChange={(e) => void save({ semanticSearch: e.target.checked }, 'Search code by meaning')} />
        </label>
        <label className="flex flex-wrap items-center gap-3 p-4">
          <span className="min-w-[14rem] flex-1 text-fg">Checker model when it only re-checks its own findings
            <span className="block text-xs text-muted">From round 2, the Checker mostly confirms that what it found was fixed. A cheaper model is enough for that; a first review keeps the Checker's own model.</span>
          </span>
          <select className={clsx(cell, '!w-44')} value={s.recheckModel ?? ''} aria-label="Checker model for re-checks"
            onChange={(e) => void save({ recheckModel: e.target.value || null }, 'Checker model for re-checks')}>
            <option value="">Same as the Checker</option>
            {data.models.map((m) => <option key={m} value={m}>{modelName(m)}</option>)}
          </select>
        </label>
        <label className="flex flex-wrap items-center gap-3 p-4">
          <span className="min-w-[14rem] flex-1 text-fg">Builder rounds before the task comes back to you</span>
          <input className={clsx(cell, '!w-20')} type="number" min="1" max="20" step="1" defaultValue={s.maxRounds} key={`mr-${s.maxRounds}`}
            onBlur={(e) => { const n = num(e.target.value, 1); if (n !== null && n !== s.maxRounds) void save({ maxRounds: Math.round(n) }, 'Rounds'); }} />
        </label>
        <label className="flex flex-wrap items-center gap-3 p-4">
          <span className="min-w-[14rem] flex-1 text-fg">Agents running at the same time</span>
          <input className={clsx(cell, '!w-20')} type="number" min="1" max="16" step="1" defaultValue={s.maxAgents} key={`ma-${s.maxAgents}`}
            onBlur={(e) => { const n = num(e.target.value, 1); if (n !== null && n !== s.maxAgents) void save({ maxAgents: Math.round(n) }, 'Agents at once'); }} />
        </label>
        <div className="flex flex-wrap items-center gap-3 p-4">
          <span className="min-w-[14rem] flex-1 text-fg">Stronger model for the Builder after repeated send-backs</span>
          <label className="flex items-center gap-1.5 text-muted">From round
            <input className={clsx(cell, '!w-16')} type="number" min="2" max="20" step="1" disabled={!s.coderEscalation}
              defaultValue={s.coderEscalation?.fromRound ?? 3} key={`ce-${s.coderEscalation?.fromRound}`}
              onBlur={(e) => { const n = num(e.target.value, 2); if (s.coderEscalation && n !== null && n !== s.coderEscalation.fromRound) void save({ coderEscalation: { ...s.coderEscalation, fromRound: Math.round(n) } }, 'Escalation'); }} />
          </label>
          <select aria-label="Escalation model" className={cell} value={s.coderEscalation?.model ?? ''}
            onChange={(e) => void save({ coderEscalation: e.target.value ? { fromRound: s.coderEscalation?.fromRound ?? 3, model: e.target.value } : null }, 'Escalation')}>
            <option value="">off</option>
            {data.models.map((m) => <option key={m} value={m}>{modelName(m)}</option>)}
          </select>
        </div>
      </Card>
      </Section>

      <Section title="Dependency installs">
      <Card padding="none">
        <label className="block p-4 text-sm">
          <span className="font-medium text-fg">Hosts an install may reach</span>
          <span className="mb-2 mt-0.5 block text-xs text-muted">
            When your own node_modules cannot be reused, a project's install command runs in the sandbox and can reach only these hosts. Separate them with commas.
          </span>
          <input className={clsx(cell, '!w-full font-mono text-xs')} defaultValue={s.installDomains.join(', ')} key={`id-${s.installDomains.join(',')}`}
            onBlur={(e) => {
              const hosts = e.target.value.split(/[\s,]+/).map((h) => h.trim().toLowerCase()).filter(Boolean);
              if (hosts.join(',') !== s.installDomains.join(',')) void save({ installDomains: hosts }, 'Install hosts');
            }} />
        </label>
      </Card>
      </Section>

      <Section title="Alerts">
      <Card padding="none">
        <label className="flex items-start gap-3 p-4 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 rounded accent-accent" checked={s.alerts.mac} onChange={(e) => void save({ alerts: { mac: e.target.checked } }, 'Desktop notifications')} />
          <span>
            <span className="font-medium text-fg">Desktop notifications</span>
            <span className="mt-0.5 block text-xs text-muted">
              When a task asks you something, waits for your decision, stops, fails or is deployed. A toast in this app always appears, and the Chat space gets the same message when it is set up.
            </span>
          </span>
        </label>
      </Card>
      </Section>

      <div>
        <Button variant="secondary" size="sm" icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden />} onClick={() => void save(data.defaults, 'Defaults')}>Back to defaults</Button>
      </div>

      {info && (
        <Section title="This install">
          <Card padding="none" className="divide-y divide-line text-sm">
            {([
              ['Version', info.version],
              ['State folder', info.home],
              ['Claude Code CLI', info.claudeBin],
              ['Agents sign in with', info.agentAuth === 'api_key' ? 'an API key (ANTHROPIC_API_KEY)' : "the Claude Code CLI's own login"],
              ['Platform', info.platform],
            ] as Array<[string, string]>).map(([label, value]) => (
              <div key={label} className="flex flex-wrap gap-x-3 gap-y-0.5 p-4">
                <span className="w-52 flex-shrink-0 text-muted">{label}</span>
                <span className={clsx('min-w-0 flex-1 break-all text-fg', ['State folder', 'Claude Code CLI'].includes(label) && 'font-mono text-xs')}>{value}</span>
              </div>
            ))}
          </Card>
        </Section>
      )}
    </div>
  );
}
