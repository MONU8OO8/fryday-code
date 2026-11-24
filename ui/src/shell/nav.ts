/**
 * The app's places, defined once: the sidebar, the phone's tab bar and its More sheet, and the
 * command palette all read this list. `phone: 'tab'` puts an item in the tab bar; the rest go
 * under More. `also`: other addresses that belong to the same place.
 */

import { Bot, History, LayoutGrid, Lightbulb, Network, Activity, Settings, type LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** What it is for, in a few words (the command palette shows it). */
  hint: string;
  phone: 'tab' | 'more';
  also?: string[];
}

export const NAV: NavItem[] = [
  { to: '/board', label: 'Board', icon: LayoutGrid, hint: 'every task, by where it is', phone: 'tab', also: ['/home', '/tasks'] },
  { to: '/agents', label: 'Agents', icon: Bot, hint: 'who is working, and on what', phone: 'tab' },
  { to: '/graph', label: 'Graph', icon: Network, hint: 'your projects and how they call each other', phone: 'tab' },
  { to: '/history', label: 'History', icon: History, hint: 'finished tasks', phone: 'tab' },
  { to: '/lessons', label: 'Lessons', icon: Lightbulb, hint: 'what the team learned, for your OK', phone: 'more' },
  { to: '/health', label: 'Health', icon: Activity, hint: 'this computer and the scheduler', phone: 'more' },
  { to: '/setup', label: 'Settings', icon: Settings, hint: 'projects, connections, agents', phone: 'more', also: ['/settings'] },
];

/** Whether `pathname` is inside an item (itself, a sub-page, or one of its other addresses). */
export function isUnder(item: NavItem, pathname: string): boolean {
  const under = (p: string) => pathname === p || pathname.startsWith(`${p}/`);
  return under(item.to) || !!item.also?.some(under);
}

/** Where a new task is started, and where a task is opened. */
export const NEW_TASK = '/home/new';
export const taskPath = (id: string) => `/home/${encodeURIComponent(id)}`;
