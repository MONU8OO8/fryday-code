import { Routes, Route, Navigate, useParams } from 'react-router-dom';

import CommandDeck from './pages/CommandDeck';
import AgentsView from './pages/AgentsView';
import ReposView from './pages/ReposView';
import SettingsView from './pages/SettingsView';
import ConnectionsView from './pages/ConnectionsView';
import MissionView from './pages/MissionView';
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

/** An address from an earlier version, with the task id or settings page carried over. */
function Moved({ to }: { to: (p: Record<string, string | undefined>) => string }) {
  return <Navigate to={to(useParams())} replace />;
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
          <Route index element={<Navigate to="/mission" replace />} />
          <Route path="/mission" element={<MissionView />} />
          <Route path="/tasks/new" element={<MissionView creating />} />
          <Route path="/tasks/:id" element={<MissionView />} />
          <Route path="/tasks/:id/:tab" element={<MissionView />} />
          <Route path="/board" element={<BoardView />} />
          <Route path="/health" element={<HealthView />} />
          <Route path="/agents" element={<AgentsView />} />
          <Route path="/graph" element={<GraphView />} />
          <Route path="/lessons" element={<LessonsView />} />
          <Route path="/history" element={<HistoryView />} />
          <Route path="/settings" element={<SetupView />} />
          <Route path="/settings/projects" element={<BackToSetup><ReposView /></BackToSetup>} />
          <Route path="/settings/connections" element={<BackToSetup><ConnectionsView /></BackToSetup>} />
          <Route path="/settings/agents" element={<BackToSetup><SettingsView /></BackToSetup>} />
          <Route path="/settings/console" element={<BackToSetup><CommandDeck /></BackToSetup>} />
          {/* Earlier addresses, still used by links in Chat messages and old bookmarks. */}
          <Route path="/home" element={<Navigate to="/mission" replace />} />
          <Route path="/home/new" element={<Navigate to="/tasks/new" replace />} />
          <Route path="/home/:id" element={<Moved to={(p) => `/tasks/${p['id']}`} />} />
          <Route path="/home/:id/details" element={<Moved to={(p) => `/tasks/${p['id']}/work`} />} />
          <Route path="/setup" element={<Navigate to="/settings" replace />} />
          <Route path="/setup/activity" element={<Navigate to="/agents" replace />} />
          <Route path="/setup/:page" element={<Moved to={(p) => `/settings/${p['page']}`} />} />
          <Route path="/command" element={<Navigate to="/mission" replace />} />
          <Route path="/tasks" element={<Navigate to="/mission" replace />} />
          <Route path="/repos" element={<Navigate to="/settings/projects" replace />} />
          <Route path="/connections" element={<Navigate to="/settings/connections" replace />} />
          <Route path="*" element={<Navigate to="/mission" replace />} />
        </Routes>
    </AppShell>
  );
}
