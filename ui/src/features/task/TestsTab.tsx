/**
 * Tests: what the testers did on the running service and in the browser, round by round, and
 * every screenshot core kept, grouped by page, phone to desktop.
 */

import { FlaskConical } from 'lucide-react';
import { useEvidence } from '../../data/queries';
import { MediaStrip } from '../../components/DeviceFrame';
import type { StoryMedia } from '../../storyTypes';
import { Card, EmptyState, Skeleton } from '../../ui';
import VerifyCard from './VerifyCard';
import type { TaskRecordApi } from './useTaskRecord';

/** sweep-2-cart-phone.jpg → the cart page, on a phone. */
export function mediaOf(taskId: string, round: number, name: string): StoryMedia {
  const device = /-(phone|tablet|desktop)\.(png|jpe?g)$/i.exec(name)?.[1]?.toLowerCase() as StoryMedia['device'] | undefined;
  const page = name.replace(/\.(png|jpe?g)$/i, '').replace(/^sweep-\d+-/, '').replace(/-(phone|tablet|desktop)$/i, '').replace(/[-_]+/g, ' ').trim();
  return { src: `/api/tasks/${encodeURIComponent(taskId)}/evidence/${round}/${encodeURIComponent(name)}`, device: device ?? null, caption: page || 'screenshot' };
}

export default function TestsTab({ t }: { t: TaskRecordApi }) {
  const { task, rounds } = t.rec!;
  const evidence = useEvidence(task.id);
  const verified = [...rounds].reverse().filter((r) => r.verify);
  const shots = evidence.data ?? [];
  if (!verified.length && !shots.length && !evidence.isPending) {
    return <EmptyState icon={<FlaskConical className="h-5 w-5" />} title="Not tried out yet" text="When the project has a run profile, the App tester and the Page tester use the running service after the checks pass. Their reports and screenshots appear here." />;
  }
  return (
    <div className="space-y-3">
      {evidence.isPending && <Skeleton className="h-24" />}
      {shots.map((r) => (
        <Card key={r.round} padding="sm" className="p-4">
          <h3 className="text-sm font-semibold text-fg">Round {r.round} · {r.shots.length} screenshot{r.shots.length === 1 ? '' : 's'}</h3>
          <MediaStrip media={r.shots.map((n) => mediaOf(task.id, r.round, n))} />
        </Card>
      ))}
      {verified.map((r) => (
        <Card key={r.round} padding="sm" className="p-4">
          <h3 className="mb-1 text-sm font-semibold text-fg">Round {r.round}: the testers' report</h3>
          <VerifyCard taskId={task.id} round={r.round} verify={r.verify!} />
        </Card>
      ))}
    </div>
  );
}
