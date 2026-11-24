/** Light, dark, or as the computer is set. */

import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme, type Theme } from '../theme';
import { Segmented } from '../ui';

const OPTIONS: Array<{ id: Theme; label: string; icon: typeof Sun }> = [
  { id: 'system', label: 'Auto', icon: Monitor },
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
];

export default function ThemeSwitch({ iconsOnly = false }: { iconsOnly?: boolean }) {
  const [theme, setTheme] = useTheme();
  if (iconsOnly) {
    const i = OPTIONS.findIndex((o) => o.id === theme);
    const next = OPTIONS[(i + 1) % OPTIONS.length]!;
    const Icon = OPTIONS[i]!.icon;
    return (
      <button type="button" onClick={() => setTheme(next.id)} aria-label={`Theme: ${OPTIONS[i]!.label}. Switch to ${next.label}`}
        className="inline-flex h-9 w-9 items-center justify-center rounded-control text-muted hover:bg-surface-2 hover:text-fg">
        <Icon aria-hidden className="h-4 w-4" />
      </button>
    );
  }
  return <Segmented size="sm" label="Theme" value={theme} onChange={setTheme} options={OPTIONS} />;
}
