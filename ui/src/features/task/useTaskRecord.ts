/**
 * A task's full record (GET /api/tasks/:id) and the owner's actions on it. Every action shows
 * what went wrong as a toast, never swallows it, and reloads the task afterwards. Anything that
 * leaves the machine is confirmed in words that say exactly what it pushes or starts.
 */

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { coreApi } from '../../hooks/useSse';
import { useTask } from '../../data/queries';
import { keys } from '../../data/keys';
import { errorText } from '../../data/apiError';
import { askConfirm, useToast } from '../../ui';
import { payloadOf, type TaskRecord } from './model';

export function useTaskRecord(id: string) {
  const query = useTask<TaskRecord>(id);
  const client = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const enc = encodeURIComponent(id);
  const rec = query.data;

  const act = async (work: () => Promise<unknown>, success?: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      await work();
      if (success) toast({ tone: 'ok', title: success });
      return true;
    } catch (err) {
      toast({ tone: 'danger', title: 'That did not work', text: errorText(err) });
      return false;
    } finally {
      setBusy(false);
      void client.invalidateQueries({ queryKey: keys.taskAll(id) });
      void client.invalidateQueries({ queryKey: keys.overviewAll });
    }
  };

  const resolve = async (decision: 'approved' | 'rejected') => {
    const approval = rec?.approval;
    if (!approval) return;
    const payload = payloadOf(approval);
    const pushes = Array.isArray(payload.pushes) ? `\n\nThis pushes to the shared remote:\n${(payload.pushes as string[]).map((p) => `• ${p}`).join('\n')}` : '\n\nThis pushes to the shared remote.';
    const effects = Array.isArray(payload.effects) ? `\n\n${(payload.effects as string[]).map((e) => `• ${e}`).join('\n')}` : '';
    if (decision === 'approved') {
      const ask = approval.action === 'release_stg' ? `${payload.summary ?? 'Release this task'}?${pushes}\n\nIt can be reverted afterwards, not undone.`
        : approval.action === 'push_branch' ? `${payload.summary ?? 'Push this branch'}?${pushes}\n\nNothing is forced. A push cannot be taken back.`
        : approval.action === 'deploy_stg' ? `${payload.summary ?? 'Deploy staging'}?${effects}\n\nA deploy cannot be taken back; revert on staging and deploy again to undo it.`
        : approval.action === 'deploy_input' ? `${payload.summary ?? 'Answer the Jenkins prompt'}${effects}`
        : null;
      if (ask && !await askConfirm(ask, { confirm: 'Approve' })) return;
    }
    await act(() => coreApi.post(`/approvals/${encodeURIComponent(approval.id)}/resolve`, { decision }), decision === 'approved' ? 'Approved' : 'Declined');
  };

  const revert = async () => {
    const release = rec?.release;
    if (!release || !await askConfirm(`Revert this task on ${release.stg_branch}?\n\nA new commit that undoes the merge is pushed to ${release.stg_branch}. History is kept.`)) return;
    await act(() => coreApi.post(`/tasks/${enc}/release/revert`, {}), 'Reverting');
  };

  const discard = async () => {
    const names = (rec?.workspaces ?? []).filter((w) => !w.removed).map((w) => w.branch).join(', ');
    if (!await askConfirm(`Delete the worktree and the local branch ${names}?\n\nWork on it that was not merged is lost.`, { confirm: 'Delete' })) return;
    await act(() => coreApi.del(`/tasks/${enc}/workspace`), 'Workspace removed');
  };

  return {
    ...query, rec, busy, act, resolve, revert, discard,
    askAgain: () => act(() => coreApi.post(`/tasks/${enc}/approval`, {})),
    deployAgain: () => act(() => coreApi.post(`/tasks/${enc}/deploy`, {})),
    answer: (qid: string, answer: string) => act(() => coreApi.post(`/tasks/${enc}/questions/${encodeURIComponent(qid)}/answer`, { answer })),
    skipQuestions: () => act(() => coreApi.post(`/tasks/${enc}/questions/skip`, {})),
    say: (body: string) => act(() => coreApi.post(`/tasks/${enc}/messages`, { body })),
  };
}

export type TaskRecordApi = ReturnType<typeof useTaskRecord>;
