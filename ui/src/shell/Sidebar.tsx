/**
 * The desktop sidebar: the places, a New task button, the theme. Collapses to icons (the
 * choice is kept in this browser); the item you are in is marked by a sliding highlight.
 */

import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { motion } from 'motion/react';
import clsx from 'clsx';
import { PanelLeftClose, PanelLeftOpen, Plus } from 'lucide-react';
import { Logo, LogoMark, Tooltip, buttonClass } from '../ui';
import { NAV, NEW_TASK, isUnder } from './nav';
import ThemeSwitch from './ThemeSwitch';

const KEY = 'fryday-sidebar';

export default function Sidebar() {
  const { pathname } = useLocation();
  const [narrow, setNarrow] = useState(() => { try { return localStorage.getItem(KEY) === 'narrow'; } catch { return false; } });
  const toggle = () => setNarrow((n) => { try { localStorage.setItem(KEY, n ? 'wide' : 'narrow'); } catch { /* kept for this visit */ } return !n; });

  return (
    <aside aria-label="Sidebar" className={clsx('hidden md:flex flex-shrink-0 flex-col border-r border-line bg-surface transition-[width] duration-200', narrow ? 'w-[4.25rem]' : 'w-60')}>
      <div className={clsx('flex h-14 items-center border-b border-line', narrow ? 'justify-center' : 'px-4')}>
        <Link to="/mission" aria-label="FryDay Code, Mission Control" className="rounded-control">
          {narrow ? <LogoMark size={28} /> : <Logo size={26} />}
        </Link>
      </div>

      <div className={clsx('p-3', narrow && 'px-2')}>
        {narrow ? (
          <Tooltip text="New task" side="bottom">
            <Link to={NEW_TASK} aria-label="New task" className={buttonClass('primary', 'md', true)}><Plus aria-hidden className="h-4 w-4" /></Link>
          </Tooltip>
        ) : (
          <Link to={NEW_TASK} className={buttonClass('primary', 'md', true)}><Plus aria-hidden className="h-4 w-4" />New task</Link>
        )}
      </div>

      <nav aria-label="Main" className={clsx('flex-1 space-y-0.5 overflow-y-auto', narrow ? 'px-2' : 'px-3')}>
        {NAV.map((item) => {
          const active = isUnder(item, pathname);
          const Icon = item.icon;
          const link = (
            <NavLink to={item.to} aria-current={active ? 'page' : undefined} aria-label={narrow ? item.label : undefined}
              className={clsx('relative flex items-center gap-3 rounded-control py-2 text-sm transition-colors',
                narrow ? 'justify-center px-0' : 'px-3', active ? 'font-semibold text-fg' : 'text-muted hover:bg-surface-2 hover:text-fg')}>
              {active && <motion.span layoutId="nav-active" aria-hidden className="absolute inset-0 rounded-control bg-accent/10 ring-1 ring-inset ring-accent/20" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
              <Icon aria-hidden className={clsx('relative h-[18px] w-[18px] flex-shrink-0', active && 'text-accent')} />
              {!narrow && <span className="relative">{item.label}</span>}
            </NavLink>
          );
          return <div key={item.to}>{narrow ? <Tooltip text={item.label}>{link}</Tooltip> : link}</div>;
        })}
      </nav>

      <div className={clsx('flex items-center gap-2 border-t border-line p-3', narrow ? 'flex-col' : 'justify-between')}>
        <ThemeSwitch iconsOnly={narrow} />
        <button type="button" onClick={toggle} aria-label={narrow ? 'Widen the sidebar' : 'Narrow the sidebar'}
          className="inline-flex h-9 w-9 items-center justify-center rounded-control text-muted hover:bg-surface-2 hover:text-fg">
          {narrow ? <PanelLeftOpen aria-hidden className="h-4 w-4" /> : <PanelLeftClose aria-hidden className="h-4 w-4" />}
        </button>
      </div>
    </aside>
  );
}
