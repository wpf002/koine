'use client';

/**
 * Uploads a field team's wordlist CSV (concept, form, optional ipa). The API
 * rebuilds the donor ranking from it, so the page refreshes to show new scores
 * and a plan that skips what was collected.
 */

import { FORD, request } from '@/lib/api';
import type { WordlistImportResponse } from '@/lib/contracts';
import { rejectionNote } from '@/lib/domain';
import { CsvUpload, type UploadOutcome } from './CsvUpload';

function importSummary(result: WordlistImportResponse): string {
  const parts = [`${result.imported} added`];
  if (result.alreadyPresent > 0) parts.push(`${result.alreadyPresent} already present`);
  if (result.rejectedCount > 0) parts.push(rejectionNote(result.rejectedCount, result.rejected));
  return parts.join(', ');
}

export function WordlistUpload({ iso }: { iso: string }) {
  async function upload(csv: string): Promise<UploadOutcome> {
    const result = await request<WordlistImportResponse>(FORD, `/v1/languages/${iso}/wordlist`, {
      method: 'POST',
      body: { csv },
    });
    return result.ok
      ? { ok: true, message: importSummary(result.data) }
      : { ok: false, message: result.problem.message };
  }

  return (
    <CsvUpload
      label="Upload Wordlist"
      hint="CSV with columns concept, form and optional ipa"
      upload={upload}
    />
  );
}
