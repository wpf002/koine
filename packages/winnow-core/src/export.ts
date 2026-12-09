/**
 * The review queue as CSV, for teams whose workflow is a spreadsheet or a
 * Paratext notes pass rather than this dashboard.
 *
 * Rows keep queue order, so row N is what a reviewer reading top-down sees
 * Nth, and the verdict columns carry what a reviewer decided, so a judged
 * export can be sent back and measured. `parseJudgedFindings` reads that file
 * back: the finding_id column ties each row to its finding, and the verdict
 * column is the reviewer's decision.
 */

import type { CheckType, FindingStatus, Severity } from '@koine/types';
import { verdictOf, type Verdict } from './verdicts.js';

/** One finding as exported, already in queue order. */
export interface ExportFinding {
  id: string;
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
  'finding_id',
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
      finding.id,
    ];
    lines.push(cells.map(csvCell).join(','));
  });
  return `${lines.join('\r\n')}\r\n`;
}

/** One row of a judged export, ready to write back to its finding. */
export interface JudgedRow {
  /** 1-based data row, not counting the header. */
  row: number;
  findingId: string;
  status: FindingStatus;
  reviewNote: string | null;
}

export interface RejectedJudgedRow {
  row: number;
  reason: string;
}

export interface ParsedJudgedFindings {
  judged: JudgedRow[];
  /** Rows with no verdict yet. Not an error: a reviewer may stop partway. */
  blank: number;
  rejected: RejectedJudgedRow[];
}

/**
 * Words a reviewer typing into a spreadsheet uses for each verdict, besides
 * the exported values themselves. Matched after trimming and lower-casing.
 */
const VERDICT_WORDS: ReadonlyMap<string, Verdict> = new Map([
  ['worth', 'worth'],
  ['worth reading', 'worth'],
  ['yes', 'worth'],
  ['y', 'worth'],
  ['not_worth', 'not_worth'],
  ['not worth', 'not_worth'],
  ['not worth it', 'not_worth'],
  ['no', 'not_worth'],
  ['n', 'not_worth'],
]);

const REQUIRED_JUDGED_COLUMNS = ['finding_id', 'verdict'] as const;

/** Which required columns the header is missing, so the caller can say so once. */
export function missingJudgedColumns(headers: readonly string[]): string[] {
  const present = new Set(headers.map((header) => header.trim().toLowerCase()));
  return REQUIRED_JUDGED_COLUMNS.filter((name) => !present.has(name));
}

function judgedCell(record: Readonly<Record<string, string>>, name: string): string {
  for (const [header, value] of Object.entries(record)) {
    if (header.trim().toLowerCase() === name) return value.trim();
  }
  return '';
}

/** Undoes `csvCell`'s apostrophe, so a note survives export and import unchanged. */
function undefuse(value: string): string {
  const defused = value.startsWith("'") && FORMULA_PREFIXES.some((p) => value.startsWith(p, 1));
  return defused ? value.slice(1) : value;
}

/**
 * A worth-reading verdict keeps FIXED when the export said so, because a fix
 * is a stronger statement than a read and the verdict column cannot carry it.
 */
function statusFor(verdict: Verdict, exportedStatus: string): FindingStatus {
  if (verdict === 'not_worth') return 'DISMISSED';
  return exportedStatus.toUpperCase() === 'FIXED' ? 'FIXED' : 'REVIEWED';
}

export function parseJudgedFindings(
  records: readonly Readonly<Record<string, string>>[],
): ParsedJudgedFindings {
  const judged: JudgedRow[] = [];
  const rejected: RejectedJudgedRow[] = [];
  const firstRowById = new Map<string, number>();
  let blank = 0;

  for (const [index, record] of records.entries()) {
    const row = index + 1;
    const findingId = judgedCell(record, 'finding_id');
    const verdictText = judgedCell(record, 'verdict');
    if (!verdictText) {
      blank++;
      continue;
    }
    if (!findingId) {
      rejected.push({ row, reason: 'No finding_id.' });
      continue;
    }
    const verdict = VERDICT_WORDS.get(verdictText.toLowerCase());
    if (!verdict) {
      rejected.push({ row, reason: `Unknown verdict "${verdictText}".` });
      continue;
    }
    const firstRow = firstRowById.get(findingId);
    if (firstRow !== undefined) {
      rejected.push({ row, reason: `Finding already judged in row ${firstRow}.` });
      continue;
    }
    firstRowById.set(findingId, row);
    const note = undefuse(judgedCell(record, 'review_note'));
    judged.push({
      row,
      findingId,
      status: statusFor(verdict, judgedCell(record, 'status')),
      reviewNote: note || null,
    });
  }

  return { judged, blank, rejected };
}
