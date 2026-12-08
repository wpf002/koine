'use client';

/**
 * Loads a USFM draft into a project that has only its source, then runs the
 * checks so the queue fills in one step.
 */

import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { request, WINNOW } from '@/lib/api';
import { useDelayedFlag } from '@/lib/use-delayed-flag';
import styles from './RunChecksButton.module.css';

const USFM_ACCEPT = '.usfm,.sfm,.SFM,.txt';

export function DraftUpload({ projectId }: { projectId: string }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, startTransition] = useTransition();
  const busy = uploading || refreshing;
  const showBusy = useDelayedFlag(busy);

  async function upload(file: File) {
    setUploading(true);
    setError(null);
    const loaded = await request(WINNOW, `/v1/projects/${projectId}/draft`, {
      method: 'PUT',
      body: { draftUsfm: await file.text() },
    });
    if (!loaded.ok) {
      setUploading(false);
      setError(loaded.problem.message);
      return;
    }
    await request(WINNOW, `/v1/projects/${projectId}/runs`, { method: 'POST', body: {} });
    setUploading(false);
    startTransition(() => router.refresh());
  }

  return (
    <span className={styles.wrap}>
      <button
        type="button"
        className="btn btn--primary"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        aria-busy={busy}
      >
        {showBusy ? 'Uploading…' : 'Upload Draft'}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={USFM_ACCEPT}
        hidden
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void upload(file);
          event.target.value = '';
        }}
      />
      {error && (
        <span role="alert" className={styles.error}>
          {error}
        </span>
      )}
    </span>
  );
}
