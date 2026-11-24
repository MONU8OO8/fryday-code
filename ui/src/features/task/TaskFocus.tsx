/**
 * One task, in the middle of Mission Control: who it is with and how far it got (the journey),
 * what the owner can do now, and six views of it: Chat, Rounds & checks, Tests, Release, Flow,
 * Tokens. The tab is part of the address (/tasks/T-12/tests), so a link opens the right view.
 */

import { useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowLeft, ClipboardCheck, Coins, FlaskConical, GitFork, MessagesSquare, MoreHorizontal, Rocket, Square, Trash2, XCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useStory } from '../../data/queries';
import { coreApi } from '../../hooks/useSse';
import { ago } from '../../plain';
import { fmtTokens } from '../../agents';
import JourneyLine from '../../components/JourneyLine';
import BoardStrip from '../../components/BoardStrip';
import { Alert, Badge, Button, Menu, Skeleton, TabPanel, Tabs, askConfirm, type TabItem } from '../../ui';
import { PLAIN_STATE, stateTone } from './model';
import { useTaskRecord } from './useTaskRecord';
import TaskChat from './TaskChat';
import WorkTab from './WorkTab';
import TestsTab from './TestsTab';
import ReleaseTab from './ReleaseTab';
import FlowTab from './FlowTab';
import TokensTab from './TokensTab';

export type TaskTab = 'chat' | 'work' | 'tests' | 'release' | 'flow' | 'tokens';
export const TASK_TABS: TaskTab[] = ['chat', 'work', 'tests', 'release', 'flow', 'tokens'];

export default function TaskFocus({ id, tab }: { id: string; tab: TaskTab }) {
  const navigate = useNavigate();
  const story = useStory(id);
  const t = useTaskRecord(id);
  const enc = encodeURIComponent(id);

  if (story.error || t.error) {
    return (
      <div className="p-4 md:p-6">
        <Alert tone="danger" title="Could not open this task" onRetry={() => { void story.refetch(); void t.refetch(); }}>{(story.error ?? t.error)!.message}</Alert>
      </div>
    );
  }
  if (!story.data) {
    return (
      <div role="status" aria-label="Loading the task" className="space-y-3 p-4 md:p-6">
        <Skeleton className="h-6 w-2/3" /><Skeleton className="h-4 w-1/3" /><Skeleton className="h-12" /><Skeleton className="h-64" />
      </div>
    );
  }
  const s = story.data;
  const rec = t.rec;
  const openQuestions = s.items.filter((i) => i.action?.kind === 'answer').length;
  const pending = rec?.approval?.state === 'pending' ? 1 : 0;
  const tabs: Array<TabItem<TaskTab>> = [
    { id: 'chat', label: 'Chat', icon: MessagesSquare, count: openQuestions + (s.items.some((i) => i.action?.kind === 'approve') ? 1 : 0) },
    { id: 'work', label: 'Rounds & checks', icon: ClipboardCheck, count: rec?.rounds.length },
    { id: 'tests', label: 'Tests', icon: FlaskConical },
    { id: 'release', label: 'Release', icon: Rocket, count: pending },
    { id: 'flow', label: 'Flow', icon: GitFork },
    { id: 'tokens', label: 'Tokens', icon: Coins },
  ];
  const stop = async () => {
    if (!await askConfirm('Stop this task?\n\nAgents stop and open questions are withdrawn. Nothing already done is undone, and a build already running in Jenkins keeps running there.', { confirm: 'Stop' })) return;
    await t.act(() => coreApi.post(`/tasks/${enc}/stop`, {}), 'Stopped');
  };
  const close = async () => {
    if (!await askConfirm('Close this task for good?\n\nAgents stop and it moves to History as stopped. What was committed stays on its branch; nothing is pushed or undone.', { confirm: 'Close task' })) return;
    if (await t.act(() => coreApi.del(`/tasks/${enc}`), 'Task closed')) navigate('/mission');
  };
  const ended = s.task.state === 'deployed' || s.task.state === 'failed';
  const more = [
    ...(rec?.workspaces.some((w) => !w.removed) ? [{ label: 'Discard its workspace', icon: Trash2, danger: true, onSelect: () => void t.discard() }] : []),
    ...(!ended ? [{ label: 'Close this task', icon: XCircle, danger: true, onSelect: () => void close() }] : []),
  ];

  return (
    <motion.div key={id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} className="flex min-h-full flex-col">
      <div className="border-b border-line bg-surface/60 px-4 pb-0 pt-3 md:px-6">
        <div className="flex items-start gap-3">
          <Link to="/mission" aria-label="Back to Mission Control" className="-ml-1 mt-0.5 rounded-control p-1 text-muted hover:bg-surface-2 hover:text-fg xl:hidden"><ArrowLeft aria-hidden className="h-4 w-4" /></Link>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <span className="font-mono">{id}</span>
              <Badge tone={stateTone(s.task.state)} dot={!['deployed', 'failed', 'queued'].includes(s.task.state)}>{PLAIN_STATE[s.task.state] ?? s.task.state}</Badge>
              {s.board?.bug && <Badge tone="bad">Bug</Badge>}
            </div>
            <h1 title={s.task.title} className="mt-1 line-clamp-2 break-words text-title text-fg">{s.task.title}</h1>
            <p className="mt-0.5 text-sm text-muted">
              {s.board?.kind === 'initiative' ? `Split into ${s.board.children.length} tasks` : s.task.projectName ?? 'Project not chosen yet'} · started {ago(s.task.createdAt)} · {fmtTokens(s.task.budget.usedTokens)} of {fmtTokens(s.task.budget.limitTokens)} tokens
            </p>
          </div>
          <div className="flex flex-shrink-0 items-center gap-1">
            {s.canStop && <Button variant="secondary" size="sm" disabled={t.busy} onClick={() => void stop()} icon={<Square aria-hidden className="h-3.5 w-3.5 text-danger" />}>Stop</Button>}
            {more.length > 0 && <Menu label="More actions" trigger={<MoreHorizontal aria-hidden className="h-4 w-4" />} items={more} />}
          </div>
        </div>
        <div className="mt-2"><JourneyLine key={id} journey={s.journey} compact /></div>
        {s.board && (
          <BoardStrip board={s.board} notStarted={s.task.state === 'queued'} busy={t.busy}
            onChange={(change) => void t.act(() => coreApi.patch(`/tasks/${enc}/board`, change))}
            onDropDependency={(dep) => void t.act(() => coreApi.del(`/tasks/${enc}/dependencies/${encodeURIComponent(dep)}`))} />
        )}
        <Tabs label="Views of this task" idBase={`task-${id}`} tabs={tabs} value={tab} onChange={(next) => navigate(`/tasks/${enc}${next === 'chat' ? '' : `/${next}`}`, { replace: true })} className="-mx-1 mt-2" />
      </div>
      <div className="flex min-h-0 flex-1 flex-col px-4 py-4 md:px-6">
        <TabPanel id="chat" value={tab} idBase={`task-${id}`} className="flex min-h-0 flex-1 flex-col"><TaskChat story={s} busy={t.busy} act={t.act} /></TabPanel>
        {tab !== 'chat' && !rec && <Skeleton className="h-48" />}
        {rec && (
          <>
            <TabPanel id="work" value={tab} idBase={`task-${id}`}><WorkTab t={t} /></TabPanel>
            <TabPanel id="tests" value={tab} idBase={`task-${id}`}><TestsTab t={t} /></TabPanel>
            <TabPanel id="release" value={tab} idBase={`task-${id}`}><ReleaseTab t={t} /></TabPanel>
            <TabPanel id="flow" value={tab} idBase={`task-${id}`}><FlowTab t={t} /></TabPanel>
            <TabPanel id="tokens" value={tab} idBase={`task-${id}`}><TokensTab t={t} /></TabPanel>
          </>
        )}
      </div>
    </motion.div>
  );
}
