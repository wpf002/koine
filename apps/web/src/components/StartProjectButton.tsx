'use client';

/**
 * Creates a Winnow project from a Ford donor: the donor's fullest eBible text
 * becomes the source, and the reviewer lands on the new project.
 */

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { request, WINNOW } from '@/lib/api';
import type { ImportResult } from '@/lib/contracts';
import { useDelayedFlag } from '@/lib/use-delayed-flag';
import styles from './RunChecksButton.module.css';

export function StartProjectButton({
  targetIso,
  targetName,
  donorIso,
  donorName,
}: {
  targetIso: string;
  targetName: string;
  donorIso: string;
  donorName: string;
}) {
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const showBusy = useDelayedFlag(starting);

  async function start() {
    setStarting(true);
    setError(null);
    const result = await request<ImportResult>(WINNOW, '/v1/projects/ebible', {
      method: 'POST',
      body: { name: `${targetName} from ${donorName}`, targetIso, donorIso },
    });
    if (!result.ok) {
      setStarting(false);
      setError(result.problem.message);
      return;
    }
    router.push(`/projects/${result.data.id}`);
  }

  return (
    <span className={styles.wrap}>
      <button
        type="button"
        className="btn"
        onClick={() => void start()}
        disabled={starting}
        aria-busy={starting}
        aria-label={`Start a ${targetName} project from ${donorName}`}
      >
        {showBusy ? 'Starting…' : 'Start Project'}
      </button>
      {error && (
        <span role="alert" className={styles.error}>
          {error}
        </span>
      )}
    </span>
  );
}
