'use client';

/**
 * Starts a check run and refreshes the server-rendered page around it. A run
 * on a whole New Testament finishes in about a second, so the request is
 * awaited directly; the busy label only appears past the point a person
 * would notice the wait.
 */

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { request, WINNOW } from '@/lib/api';
import styles from './RunChecksButton.module.css';

const BUSY_LABEL_DELAY_MS = 400;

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
  const [showBusy, setShowBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, startTransition] = useTransition();
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!running) {
      setShowBusy(false);
      return;
    }
    const timer = window.setTimeout(() => setShowBusy(true), BUSY_LABEL_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [running]);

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
