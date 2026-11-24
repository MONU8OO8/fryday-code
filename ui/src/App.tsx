import { Routes, Route, Navigate, useParams } from 'react-router-dom';
import CommandDeck from './pages/CommandDeck';
import AgentsView from './pages/AgentsView';
import ReposView from './pages/ReposView';
import SettingsView from './pages/SettingsView';
import ConnectionsView from './pages/ConnectionsView';
import HomeView from './pages/HomeView';
import HistoryView from './pages/HistoryView';
import BoardView from './pages/BoardView';
import HealthView from './pages/HealthView';
import GraphView from './pages/GraphView';
import LessonsView from './pages/LessonsView';
import SetupView, { BackToSetup } from './pages/SetupView';
import { SessionGate } from './Session';
import PublicDemoBanner from './demo/DemoBanner';
import { useSystem } from './hooks/useSystem';
import { Badge } from './ui';
import AppShell, { Providers } from './shell/AppShell';

export default function App() {
  // The public demo has no core and no owner to sign in: it is a replay in the browser.
  if (import.meta.env.VITE_DEMO === '1') return <Providers><Shell /></Providers>;
  return (
    <SessionGate>
      <Providers><Shell /></Providers>
    </SessionGate>
  );
}

/** An old task link (/tasks/:id) opens the task on Home. */
function TaskRedirect() {
  const { id } = useParams();
  return <Navigate to={`/home/${id}`} replace />;
}

/** `fryday-code demo`: say plainly that the agents are stand-ins. */
function DemoBanner() {
  const system = useSystem();
  if (!system?.demo) return null;
  return (
    <div role="note" className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 px-4 py-1.5 text-xs text-muted bg-warn/10 border-b border-warn/30 flex-shrink-0">
      <Badge tone="warn">Demo mode</Badge>
      <span>Stand-in agents, no AI calls. They follow a script on a sample project; nothing leaves this computer.</span>
    </div>
  );
}

function Shell() {
  return (
    <AppShell banner={import.meta.env.VITE_DEMO === '1' ? <PublicDemoBanner /> : <DemoBanner />}>
        <Routes>
          <Route index element={<Navigate to="/board" replace />} />
          <Route path="/board" element={<BoardView />} />
          <Route path="/health" element={<HealthView />} />
          <Route path="/agents" element={<AgentsView />} />
          <Route path="/graph" element={<GraphView />} />
          <Route path="/lessons" element={<LessonsView />} />
          <Route path="/home" element={<HomeView />} />
          <Route path="/home/new" element={<HomeView creating />} />
          <Route path="/home/:id" element={<HomeView />} />
          <Route path="/home/:id/details" element={<HomeView details />} />
          <Route path="/history" element={<HistoryView />} />
          <Route path="/setup" element={<SetupView />} />
          <Route path="/setup/projects" element={<BackToSetup><ReposView /></BackToSetup>} />
          <Route path="/setup/connections" element={<BackToSetup><ConnectionsView /></BackToSetup>} />
          <Route path="/setup/agents" element={<BackToSetup><SettingsView /></BackToSetup>} />
          <Route path="/setup/activity" element={<Navigate to="/agents" replace />} />
          <Route path="/setup/console" element={<BackToSetup><CommandDeck /></BackToSetup>} />
          {/* Earlier addresses, still used by links in Chat messages and old bookmarks. */}
          <Route path="/command" element={<Navigate to="/home" replace />} />
          <Route path="/tasks" element={<Navigate to="/home" replace />} />
          <Route path="/tasks/:id" element={<TaskRedirect />} />
          <Route path="/repos" element={<Navigate to="/setup/projects" replace />} />
          <Route path="/connections" element={<Navigate to="/setup/connections" replace />} />
          <Route path="/settings" element={<Navigate to="/setup/agents" replace />} />
          <Route path="*" element={<Navigate to="/board" replace />} />
        </Routes>
    </AppShell>
  );
}
