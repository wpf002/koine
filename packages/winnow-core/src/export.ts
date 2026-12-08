/**
 * The review queue as CSV, for teams whose workflow is a spreadsheet or a
 * Paratext notes pass rather than this dashboard.
 *
 * Rows keep queue order, so row N is what a reviewer reading top-down sees
 * Nth, and the verdict columns carry what a reviewer decided, so a judged
 * export can be sent back and measured.
 */

import type { CheckType, FindingStatus, Severity } from '@koine/types';
import { verdictOf } from './verdicts.js';

/** One finding as exported, already in queue order. */
export interface ExportFinding {
  ref: string;
  checkType: CheckType;
  severity: Severity;
  score: number;
  message: string;
  status: FindingStatus;
  reviewNote: string | null;
  reviewedAt: Date | null;
}

export const FINDINGS_CSV_HEADER = [
  'rank',
  'ref',
  'check_type',
  'severity',
  'score',
  'message',
  'status',
  'verdict',
  'review_note',
  'reviewed_at',
] as const;

/**
 * A spreadsheet runs a cell that starts with one of these as a formula. Draft
 * text reaches the message column, so a leading apostrophe makes it text.
 */
const FORMULA_PREFIXES = ['=', '+', '-', '@', '\t', '\r'];
const SCORE_DIGITS = 4;

function csvCell(value: string): string {
  const safe = FORMULA_PREFIXES.some((prefix) => value.startsWith(prefix)) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function findingsToCsv(findings: readonly ExportFinding[]): string {
  const lines = [FINDINGS_CSV_HEADER.join(',')];
  findings.forEach((finding, index) => {
    const cells = [
      String(index + 1),
      finding.ref,
      finding.checkType,
      finding.severity,
      finding.score.toFixed(SCORE_DIGITS),
      finding.message,
      finding.status,
      verdictOf(finding.status) ?? '',
      finding.reviewNote ?? '',
      finding.reviewedAt?.toISOString() ?? '',
    ];
    lines.push(cells.map(csvCell).join(','));
  });
  return `${lines.join('\r\n')}\r\n`;
}
