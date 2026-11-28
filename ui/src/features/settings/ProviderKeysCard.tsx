/**
 * Your own API keys for OpenAI, Google Gemini and xAI Grok, the providers the agent loop runs
 * on. Core keeps each key in a file only you can read and never shows it again; "Check" asks the
 * provider which models the key may use, so the Agents page can be filled in with a real id.
 */

import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { useCoreApi } from '../../hooks/useSse';
import { Button, Card, Field, askConfirm } from '../../ui';
import ConnectionHead from './ConnectionHead';
import { errorText } from '../../data/apiError';
import type { ProviderId, ProviderView } from './providers';

interface Runners { providers: ProviderView[] }

function ProviderRow({ p, onChange }: { p: ProviderView; onChange: (next: Runners) => void }) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [models, setModels] = useState<string[] | null>(null);
  const api = useCoreApi();

  const run = async (work: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await work(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => { onChange(await api.put(`/runners/providers/${p.id}/key`, { key })); setKey(''); setModels(null); });
  };
  const check = () => run(async () => { setModels((await api.post(`/runners/providers/${p.id}/check`, {})).models ?? []); });
  const forget = async () => {
    if (!await askConfirm(`Forget the ${p.name} key? Agents set to ${p.company} stop being able to start until a key is added again.`)) return;
    void run(async () => { onChange(await api.del(`/runners/providers/${p.id}/key`)); setModels(null); });
  };

  return (
    <div className="space-y-2 border-t border-line pt-4 first:border-0 first:pt-0">
      <ConnectionHead icon={<KeyRound className="h-4 w-4" />} title={p.name} tone={p.keySet ? 'ok' : 'neutral'} state={p.keySet ? 'Key set' : 'No key'} optional />
      <form onSubmit={save} className="flex flex-wrap items-end gap-2">
        <Field label={`${p.name} API key`} wrapperClassName="min-w-[16rem] flex-1" className="font-mono text-xs" type="password" value={key} onChange={(e) => setKey(e.target.value)}
          placeholder={p.keySet ? 'a key is set; paste a new one to replace it' : `${p.company} API key`} autoComplete="off" />
        <Button type="submit" disabled={busy || !key.trim()}>Save</Button>
        {p.keySet && <Button variant="secondary" disabled={busy} onClick={() => void check()}>Check</Button>}
        {p.keySet && <Button variant="ghost" disabled={busy} onClick={() => void forget()}>Forget key</Button>}
      </form>
      {models && (
        <p role="status" className="text-xs text-ok">
          The key works: {models.length} model{models.length === 1 ? '' : 's'} available
          {models.length > 0 && <>, for example <code className="font-mono text-fg">{models.slice(0, 4).join(', ')}</code></>}.
        </p>
      )}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}

export default function ProviderKeysCard() {
  const [r, setR] = useState<Runners | null>(null);
  const [error, setError] = useState('');
  const api = useCoreApi();
  useEffect(() => { api.get('/runners').then(setR).catch((e) => setError(errorText(e))); }, []);

  if (!r) return error ? <p role="alert" className="text-sm text-danger">{error}</p> : null;
  return (
    <Card className="space-y-4">
      <div className="flex items-start gap-2 text-sm text-fg">
        <ShieldCheck aria-hidden className="mt-0.5 h-4 w-4 flex-shrink-0 text-ok" />
        <span>
          Any agent can run on your own OpenAI, Gemini or Grok key instead of Claude, through FryDay's own agent loop: the model only asks for a tool,
          and FryDay checks every request with <span className="font-semibold">the same checks as Claude Code</span> before carrying it out, with its shell in the same sandbox.
          A key is kept on this computer, readable only by you, and never shown again or given to an agent.
        </span>
      </div>
      <p className="text-xs text-muted">
        Choose the agents on the Agents page. A project's code goes to a provider only after you allow it on the Projects page; otherwise the task comes to you, and FryDay never quietly uses Claude instead.
      </p>
      {r.providers.map((p) => <ProviderRow key={p.id as ProviderId} p={p} onChange={setR} />)}
    </Card>
  );
}
