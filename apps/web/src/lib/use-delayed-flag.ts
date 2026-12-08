'use client';

import { useEffect, useState } from 'react';

/** Below this a wait reads as instant, so no busy label is shown. */
export const BUSY_LABEL_DELAY_MS = 400;

/** True once `active` has stayed true for `delayMs`; false as soon as it ends. */
export function useDelayedFlag(active: boolean, delayMs: number = BUSY_LABEL_DELAY_MS): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!active) {
      setShown(false);
      return;
    }
    const timer = window.setTimeout(() => setShown(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [active, delayMs]);
  return shown;
}
