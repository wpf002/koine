'use client';

/**
 * Loads a USFM draft into a project that has only its source, or the revised
 * books of one that has a draft, then runs the checks so the queue updates in
 * one step.
 */

import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { request, WINNOW } from '@/lib/api';
import { useDelayedFlag } from '@/lib/use-delayed-flag';
import styles from './RunChecksButton.module.css';

const USFM_ACCEPT = '.usfm,.sfm,.SFM,.txt';

const UPLOADS = {
  draft: { path: 'draft', bodyKey: 'draftUsfm', label: 'Upload Draft', button: 'btn btn--primary' },
  revision: {
    path: 'revision',
    bodyKey: 'revisionUsfm',
    label: 'Upload Revision',
    button: 'btn btn--quiet',
  },
} as const;

export function DraftUpload({
  projectId,
  kind = 'draft',
}: {
  projectId: string;
  kind?: keyof typeof UPLOADS;
}) {
  const upload = UPLOADS[kind];
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, startTransition] = useTransition();
  const busy = uploading || refreshing;
  const showBusy = useDelayedFlag(busy);

  async function send(file: File) {
    setUploading(true);
    setError(null);
    const loaded = await request(WINNOW, `/v1/projects/${projectId}/${upload.path}`, {
      method: 'PUT',
      body: { [upload.bodyKey]: await file.text() },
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
        className={upload.button}
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        aria-busy={busy}
      >
        {showBusy ? 'Uploading…' : upload.label}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={USFM_ACCEPT}
        hidden
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void send(file);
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
