/** The phone's navigation: the most used places in a bar at the bottom, the rest under More. */

import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import { MoreHorizontal, Plus } from 'lucide-react';
import { Sheet } from '../ui';
import { NAV, NEW_TASK, isUnder } from './nav';

export default function BottomTabs() {
  const { pathname } = useLocation();
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [pathname]);
  const tabs = NAV.filter((n) => n.phone === 'tab');
  const rest = NAV.filter((n) => n.phone === 'more');
  const tab = 'flex flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-micro transition-colors';
  return (
    <>
      <Sheet open={more} onClose={() => setMore(false)} title="More">
        <div className="space-y-1">
          <NavLink to={NEW_TASK} className="flex items-center gap-3 rounded-control px-3 py-3 text-sm font-semibold text-accent hover:bg-accent/10">
            <Plus aria-hidden className="h-[18px] w-[18px]" />New task
          </NavLink>
          {rest.map((n) => {
            const Icon = n.icon;
            const active = isUnder(n, pathname);
            return (
              <NavLink key={n.to} to={n.to} aria-current={active ? 'page' : undefined}
                className={clsx('flex items-center gap-3 rounded-control px-3 py-3 text-sm', active ? 'bg-accent/10 font-semibold text-accent' : 'text-fg hover:bg-surface-2')}>
                <Icon aria-hidden className="h-[18px] w-[18px]" />
                <span className="flex-1">{n.label}</span>
                <span className="text-xs text-muted">{n.hint}</span>
              </NavLink>
            );
          })}
        </div>
      </Sheet>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        {tabs.map((n) => {
          const Icon = n.icon;
          const active = isUnder(n, pathname);
          return (
            <NavLink key={n.to} to={n.to} aria-current={active ? 'page' : undefined} className={clsx(tab, active ? 'font-semibold text-accent' : 'text-muted')}>
              <Icon aria-hidden className={clsx('h-5 w-5 transition-transform', active && 'scale-110')} />{n.label}
            </NavLink>
          );
        })}
        <button type="button" onClick={() => setMore(true)} aria-haspopup="dialog" className={clsx(tab, rest.some((n) => isUnder(n, pathname)) ? 'font-semibold text-accent' : 'text-muted')}>
          <MoreHorizontal aria-hidden className="h-5 w-5" />More
        </button>
      </nav>
    </>
  );
}
