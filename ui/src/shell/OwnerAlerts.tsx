/**
 * What needs the owner (a question, a decision, a task that stopped or finished) as a toast:
 * the same nudges as the Mac notification and the Chat space. Clicking one opens the task.
 */

import { useNavigate } from 'react-router-dom';
import { useSse } from '../hooks/useSse';
import { useToast, type ToastTone } from '../ui';
import { taskPath } from './nav';

const KIND: Record<string, { tone: ToastTone; label: string }> = {
  question: { tone: 'warn', label: 'A question for you' },
  decision: { tone: 'warn', label: 'Needs your decision' },
  stopped: { tone: 'warn', label: 'Back with you' },
  failed: { tone: 'danger', label: 'Failed' },
  done: { tone: 'ok', label: 'Done' },
};

export default function OwnerAlerts() {
  const toast = useToast();
  const navigate = useNavigate();
  useSse('/api/events', (ev) => {
    if (ev['type'] !== 'owner_alert') return;
    const taskId = String(ev['taskId'] ?? '');
    const k = KIND[String(ev['kind'] ?? 'stopped')] ?? KIND['stopped']!;
    toast({
      key: `alert:${taskId}`, tone: k.tone, title: k.label, duration: 12_000,
      text: String(ev['title'] ?? '').replace(/^T-\d+\s*·\s*/, `${taskId} · `),
      onClick: taskId ? () => navigate(taskPath(taskId)) : undefined,
    });
  });
  return null;
}
