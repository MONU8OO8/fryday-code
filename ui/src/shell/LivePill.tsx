/** Whether the dashboard is live: the event stream, agents at work, tokens counted today. */

import clsx from 'clsx';
import { useStreamStatus } from '../hooks/useSse';
import { useHealth } from '../hooks/useHealth';
import { useUsageToday } from '../data/queries';
import { countedTokens, fmtTokens } from '../agents';
import { StatusDot, Tooltip } from '../ui';

export default function LivePill({ compact = false }: { compact?: boolean }) {
  const status = useStreamStatus();
  const health = useHealth();
  const today = useUsageToday();
  const working = health?.scheduler?.slots.used ?? 0;
  const live = status === 'live';
  const label = live ? (working ? `${working} agent${working === 1 ? '' : 's'} working` : 'Live') : status === 'connecting' ? 'Connecting' : 'Reconnecting';
  const tokens = today.data ? countedTokens(today.data) : null;
  return (
    <Tooltip side="bottom" text={live ? 'Updates arrive as they happen' : 'Live updates paused; reconnecting'}>
      <span className={clsx('inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium tabular-nums',
        live ? 'border-line text-fg' : 'border-warn/40 bg-warn/10 text-warn')}>
        <StatusDot tone={live ? (working ? 'accent' : 'ok') : 'warn'} pulse={live && working > 0} />
        <span className={clsx(compact && 'sr-only')}>{label}</span>
        {!compact && tokens !== null && <span className="border-l border-line pl-2 text-muted">{fmtTokens(tokens)} today</span>}
      </span>
    </Tooltip>
  );
}
