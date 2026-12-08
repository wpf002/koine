'use client';

/**
 * Uploads a findings export a reviewer judged offline. The verdicts land on
 * the server; `onImported` gets the changed findings so the queue already in
 * memory shows them without a reload.
 */

import { request, WINNOW } from '@/lib/api';
import type { VerdictImportResponse } from '@/lib/contracts';
import { rejectionNote } from '@/lib/domain';
import { CsvUpload, type UploadOutcome } from './CsvUpload';

function importSummary(result: VerdictImportResponse): string {
  const parts = [`${result.applied} judged`];
  if (result.unchanged > 0) parts.push(`${result.unchanged} unchanged`);
  if (result.rejectedCount > 0) parts.push(rejectionNote(result.rejectedCount, result.rejected));
  return parts.join(', ');
}

export function VerdictImport({
  projectId,
  onImported,
}: {
  projectId: string;
  onImported: (updated: VerdictImportResponse['updated']) => void;
}) {
  async function upload(csv: string): Promise<UploadOutcome> {
    const result = await request<VerdictImportResponse>(
      WINNOW,
      `/v1/projects/${projectId}/verdicts`,
      { method: 'POST', body: { csv } },
    );
    if (!result.ok) return { ok: false, message: result.problem.message };
    onImported(result.data.updated);
    return { ok: true, message: importSummary(result.data) };
  }

  return (
    <CsvUpload
      label="Import Verdicts"
      hint="An exported CSV with the verdict column filled in: worth or not_worth"
      upload={upload}
    />
  );
}
