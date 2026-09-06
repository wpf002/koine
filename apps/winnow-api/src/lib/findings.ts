/**
 * Translating between the check engine's findings and the rows we store.
 *
 * Two things here are not obvious and are worth stating once, in one place,
 * rather than re-deriving them at every call site.
 */

import { Prisma, prisma } from '@koine/db';
import type { CheckType, FindingStatus, Severity } from '@koine/types';
import type { RankedFinding } from '@koine/winnow-core';
import { badRequest } from './errors.js';

/**
 * WHY the raw check score rides inside `evidence`.
 *
 * `Finding.score` is documented in schema.prisma as the *queue priority*, and
 * that is what the queue index (`@@index([runId, score(sort: Desc)])`) sorts
 * on — so `prioritize()`'s output goes there. But a finding also has its own
 * confidence, before corroboration from other checks on the same verse, and
 * `rollupByVerse` needs it: it combines one score per check type as
 * independent evidence, and feeding it already-blended priorities would count
 * the same corroboration twice. There is no second float column, so the raw
 * score travels in the evidence JSON under a reserved key. Rows written
 * before this key existed fall back to the priority, which degrades the
 * rollup slightly rather than breaking it.
 */
export const CHECK_SCORE_KEY = '_checkScore';

/**
 * Rows per `createMany` statement.
 *
 * A 31k-verse project can produce tens of thousands of findings. One
 * statement with all of them is a multi-megabyte query that Postgres has to
 * parse in a single go and that pins the whole payload in the driver's
 * buffer; chunking keeps each statement bounded while staying one round trip
 * per five thousand rows.
 */
export const FINDING_INSERT_CHUNK = 5_000;

export function toFindingRow(runId: string, finding: RankedFinding): Prisma.FindingCreateManyInput {
  return {
    runId,
    verseId: finding.verseId,
    checkType: finding.checkType,
    severity: finding.severity,
    score: finding.priority,
    message: finding.message,
    evidence: {
      ...finding.evidence,
      [CHECK_SCORE_KEY]: finding.score,
    } as Prisma.InputJsonValue,
  };
}

/** The columns any route needs to rebuild a RankedFinding. */
export interface StoredFinding {
  verseId: string;
  checkType: CheckType;
  severity: Severity;
  score: number;
  message: string;
  evidence: Prisma.JsonValue;
  verse: { ref: string };
}

export function toRankedFinding(row: StoredFinding): RankedFinding {
  const evidence = asEvidence(row.evidence);
  const rawScore = evidence[CHECK_SCORE_KEY];

  return {
    verseId: row.verseId,
    ref: row.verse.ref,
    checkType: row.checkType,
    severity: row.severity,
    score: typeof rawScore === 'number' ? rawScore : row.score,
    message: row.message,
    evidence,
    priority: row.score,
  };
}

/** Evidence is always written as an object; this only guards against hand-edited rows. */
export function asEvidence(value: Prisma.JsonValue): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

/** Strip the reserved key before handing evidence to a client. */
export function publicEvidence(value: Prisma.JsonValue): Record<string, unknown> {
  const { [CHECK_SCORE_KEY]: _checkScore, ...rest } = asEvidence(value);
  return rest;
}

/**
 * The queue always reads from the newest run that finished cleanly.
 *
 * A RUNNING run has an incomplete finding set and a FAILED one has an
 * arbitrary partial set, so serving either would silently show a reviewer a
 * truncated queue — the one failure mode this product cannot have.
 */
export async function latestCompleteRun(projectId: string): Promise<{
  id: string;
  startedAt: Date;
  finishedAt: Date | null;
  verseCount: number;
  checksRun: string[];
} | null> {
  return prisma.checkRun.findFirst({
    where: { projectId, status: 'COMPLETE' },
    orderBy: { startedAt: 'desc' },
    select: { id: true, startedAt: true, finishedAt: true, verseCount: true, checksRun: true },
  });
}

// ---------------------------------------------------------------------------
// Keyset pagination
// ---------------------------------------------------------------------------

/**
 * The queue is ordered by (score desc, id asc). Score alone is not unique —
 * several checks emit fixed scores, and TERM_REJECTED emits 0.95 for every
 * hit — so paging on score alone would drop or repeat rows at a page
 * boundary. The cursor therefore carries both halves of the sort key, and the
 * page predicate is a strict keyset comparison rather than an OFFSET, so a
 * reviewer who leaves the queue open while a colleague reviews rows does not
 * get a shifted page.
 */
export interface QueueCursor {
  score: number;
  id: string;
}

export function encodeCursor(cursor: QueueCursor): string {
  return Buffer.from(`${cursor.score}|${cursor.id}`, 'utf8').toString('base64url');
}

export function decodeCursor(raw: string): QueueCursor {
  const decoded = Buffer.from(raw, 'base64url').toString('utf8');
  const separator = decoded.indexOf('|');
  if (separator === -1) throw badRequest('The cursor is not a cursor issued by this endpoint.');

  const score = Number(decoded.slice(0, separator));
  const id = decoded.slice(separator + 1);
  if (!Number.isFinite(score) || id.length === 0) {
    throw badRequest('The cursor is not a cursor issued by this endpoint.');
  }

  return { score, id };
}

/** Serialized queue row. Everything a reviewer needs to judge without a second call. */
export interface QueueItem {
  id: string;
  verseId: string;
  ref: string;
  book: string;
  chapter: number;
  verse: number;
  source: string;
  draft: string | null;
  backTrans: string | null;
  checkType: CheckType;
  severity: Severity;
  status: FindingStatus;
  score: number;
  message: string;
  evidence: Record<string, unknown>;
}
