/**
 * The frame around every page: the sidebar (wide screens) or the tab bar (phones), the top bar,
 * the offline banner, and the providers every page relies on (query cache, live updates,
 * dialogs and toasts).
 */

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { queryClient } from '../data/client';
import { startLiveSync } from '../data/liveSync';
import { ConfirmProvider, ToastProvider } from '../ui';
import Sidebar from './Sidebar';
import TopBar from './TopBar';
import BottomTabs from './BottomTabs';
import OfflineBanner from './OfflineBanner';
import OwnerAlerts from './OwnerAlerts';
import CommandPalette, { usePaletteShortcut } from './CommandPalette';

export function Providers({ children }: { children: ReactNode }) {
  useEffect(() => startLiveSync(queryClient), []);
  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <ToastProvider>
          <ConfirmProvider>{children}</ConfirmProvider>
        </ToastProvider>
      </MotionConfig>
    </QueryClientProvider>
  );
}

export default function AppShell({ banner, children }: { banner?: ReactNode; children: ReactNode }) {
  const [palette, setPalette] = useState(false);
  const openPalette = useCallback(() => setPalette(true), []);
  usePaletteShortcut(openPalette);
  return (
    <div className="flex h-[100dvh] overflow-hidden bg-canvas text-fg">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-control focus:bg-surface focus:px-3 focus:py-2 focus:shadow-pop">Skip to content</a>
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onSearch={openPalette} />
        {banner}
        <OfflineBanner />
        <main id="main" className="min-h-0 flex-1 overflow-auto pb-[calc(3.75rem+env(safe-area-inset-bottom))] md:pb-0">{children}</main>
      </div>
      <BottomTabs />
      <OwnerAlerts />
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </div>
  );
}
