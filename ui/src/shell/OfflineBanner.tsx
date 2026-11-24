/** Said once the live stream has been down for a few seconds: what is shown may be out of date. */

import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useStreamStatus } from '../hooks/useSse';
import { Spinner } from '../ui';

const GRACE_MS = 3000;

export default function OfflineBanner() {
  const status = useStreamStatus();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (status !== 'reconnecting') { setShown(false); return; }
    const t = window.setTimeout(() => setShown(true), GRACE_MS);
    return () => window.clearTimeout(t);
  }, [status]);
  return (
    <AnimatePresence>
      {shown && (
        <motion.div role="status" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
          className="flex-shrink-0 overflow-hidden border-b border-warn/30 bg-warn/10">
          <div className="flex items-center justify-center gap-2 px-4 py-1.5 text-xs text-warn">
            <Spinner label="Reconnecting" />
            Lost the live connection to FryDay Code. Reconnecting; what you see may be out of date.
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
