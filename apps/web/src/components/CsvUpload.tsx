'use client';

/**
 * A button that sends a chosen CSV file's text to `upload` and shows the
 * one-line result beside it. On success the route's server data is refreshed,
 * because every upload here changes something the page rendered.
 */

import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { useDelayedFlag } from '@/lib/use-delayed-flag';
import styles from './RunChecksButton.module.css';

const CSV_ACCEPT = '.csv,text/csv';

export interface UploadOutcome {
  ok: boolean;
  message: string;
}

export function CsvUpload({
  label,
  hint,
  upload,
}: {
  label: string;
  /** Tooltip naming the columns the file needs. */
  hint: string;
  upload: (csv: string) => Promise<UploadOutcome>;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [outcome, setOutcome] = useState<UploadOutcome | null>(null);
  const [refreshing, startTransition] = useTransition();
  const busy = uploading || refreshing;
  const showBusy = useDelayedFlag(busy);

  async function send(file: File) {
    setUploading(true);
    setOutcome(null);
    const result = await upload(await file.text());
    setUploading(false);
    setOutcome(result);
    if (result.ok) startTransition(() => router.refresh());
  }

  return (
    <span className={styles.wrap}>
      <button
        type="button"
        className="btn btn--quiet"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        aria-busy={busy}
        title={hint}
      >
        {showBusy ? 'Uploading…' : label}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={CSV_ACCEPT}
        hidden
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void send(file);
          event.target.value = '';
        }}
      />
      {outcome && (
        <span
          role={outcome.ok ? 'status' : 'alert'}
          className={outcome.ok ? styles.note : styles.error}
        >
          {outcome.message}
        </span>
      )}
    </span>
  );
}
