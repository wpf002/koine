'use client';

/**
 * Uploads a field team's wordlist CSV (concept, form, optional ipa). The API
 * rebuilds the donor ranking from it, so the page refreshes to show new scores
 * and a plan that skips what was collected.
 */

import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { FORD, request } from '@/lib/api';
import type { WordlistImportResponse } from '@/lib/contracts';
import { useDelayedFlag } from '@/lib/use-delayed-flag';
import styles from './RunChecksButton.module.css';

const CSV_ACCEPT = '.csv,text/csv';

function importSummary(result: WordlistImportResponse): string {
  const parts = [`${result.imported} added`];
  if (result.alreadyPresent > 0) parts.push(`${result.alreadyPresent} already present`);
  if (result.rejectedCount > 0) {
    const first = result.rejected[0];
    parts.push(
      `${result.rejectedCount} rejected${first ? ` (row ${first.row}: ${first.reason})` : ''}`,
    );
  }
  return parts.join(', ');
}

export function WordlistUpload({ iso }: { iso: string }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const [refreshing, startTransition] = useTransition();
  const busy = uploading || refreshing;
  const showBusy = useDelayedFlag(busy);

  async function upload(file: File) {
    setUploading(true);
    setMessage(null);
    const result = await request<WordlistImportResponse>(FORD, `/v1/languages/${iso}/wordlist`, {
      method: 'POST',
      body: { csv: await file.text() },
    });
    setUploading(false);
    if (!result.ok) {
      setMessage({ text: result.problem.message, isError: true });
      return;
    }
    setMessage({ text: importSummary(result.data), isError: false });
    startTransition(() => router.refresh());
  }

  return (
    <span className={styles.wrap}>
      <button
        type="button"
        className="btn btn--quiet"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        aria-busy={busy}
        title="CSV with columns concept, form and optional ipa"
      >
        {showBusy ? 'Uploading…' : 'Upload Wordlist'}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={CSV_ACCEPT}
        hidden
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void upload(file);
          event.target.value = '';
        }}
      />
      {message && (
        <span
          role={message.isError ? 'alert' : 'status'}
          className={message.isError ? styles.error : styles.note}
        >
          {message.text}
        </span>
      )}
    </span>
  );
}
