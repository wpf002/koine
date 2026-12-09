'use client';

/**
 * Starts a check run and refreshes the server-rendered page around it. A run
 * on a whole New Testament finishes in about a second, so the request is
 * awaited directly; the busy label only appears past the point a person
 * would notice the wait.
 */

import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { request, WINNOW } from '@/lib/api';
import { useDelayedFlag } from '@/lib/use-delayed-flag';
import styles from './RunChecksButton.module.css';

export function RunChecksButton({
  projectId,
  hasRun,
  primary = false,
}: {
  projectId: string;
  hasRun: boolean;
  primary?: boolean;
}) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const showBusy = useDelayedFlag(running);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, startTransition] = useTransition();
  const buttonRef = useRef<HTMLButtonElement>(null);

  async function run() {
    setRunning(true);
    setError(null);
    const result = await request(WINNOW, `/v1/projects/${projectId}/runs`, {
      method: 'POST',
      body: {},
    });
    setRunning(false);

    if (!result.ok) {
      setError(result.problem.message);
      return;
    }
    const button = buttonRef.current;
    if (button) {
      button.classList.remove('pulse');
      // Reading layout forces a reflow, which restarts the animation when the
      // class is re-added on a button that pulsed before.
      void button.offsetWidth;
      button.classList.add('pulse');
    }
    startTransition(() => router.refresh());
  }

  const busy = running || refreshing;
  return (
    <span className={styles.wrap}>
      <button
        ref={buttonRef}
        type="button"
        className={primary ? 'btn btn--primary' : 'btn'}
        onClick={() => void run()}
        disabled={busy}
        aria-busy={busy}
      >
        {showBusy ? 'Running…' : hasRun ? 'Rerun Checks' : 'Run Checks'}
      </button>
      {error && (
        <span role="alert" className={styles.error}>
          {error}
        </span>
      )}
    </span>
  );
}
