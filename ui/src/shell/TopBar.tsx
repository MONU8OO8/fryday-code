/**
 * The bar above every page: search (⌘K) on the left, the machine and live status on the right.
 * On a phone it carries the logo, since there is no sidebar.
 */

import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import HealthStrip from '../components/HealthStrip';
import { Kbd, LogoMark } from '../ui';
import LivePill from './LivePill';
import ThemeSwitch from './ThemeSwitch';

export default function TopBar({ onSearch }: { onSearch: () => void }) {
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <header className="flex h-14 flex-shrink-0 items-center gap-3 border-b border-line bg-surface/80 px-4 backdrop-blur md:px-6">
      <Link to="/mission" aria-label="FryDay Code, Mission Control" className="rounded-control md:hidden"><LogoMark size={26} /></Link>
      <button type="button" onClick={onSearch}
        className="group flex h-9 min-w-0 flex-1 items-center gap-2 rounded-control border border-line bg-canvas px-3 text-sm text-muted transition-colors hover:border-accent/40 hover:text-fg md:max-w-md">
        <Search aria-hidden className="h-4 w-4 flex-shrink-0" />
        <span className="truncate">Search or jump to…</span>
        <span className="ml-auto hidden items-center gap-1 sm:flex"><Kbd>{mac ? '⌘' : 'Ctrl'}</Kbd><Kbd>K</Kbd></span>
      </button>
      <div className="ml-auto flex items-center gap-3">
        <HealthStrip />
        <span className="hidden sm:inline-flex"><LivePill /></span>
        <span className="sm:hidden"><LivePill compact /></span>
        <span className="md:hidden"><ThemeSwitch iconsOnly /></span>
      </div>
    </header>
  );
}
