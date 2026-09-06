/**
 * Moving a DonorRanking in and out of the DonorCandidate table.
 */

import { Prisma } from '@koine/db';
import type { DonorComponents, DonorRanking } from '@koine/types';

/**
 * WHY the rationale lives inside the `components` JSON.
 *
 * `DonorRanking` carries a plain-language sentence so a field team can argue
 * with the reasoning rather than the number — that is the point of the whole
 * module. But `DonorCandidate` has no column for it, and the function that
 * writes it (`buildRationale`) is private to @koine/ford-core, so a cached row
 * could not reproduce one. Rather than return cached rows with the sentence
 * missing — which would make the cached and computed paths differ in the one
 * field a human actually reads — it is stored next to the numbers it explains.
 * Consumers of the components object should ignore keys they do not know.
 */
const RATIONALE_KEY = 'rationale';

export function toComponentsJson(ranking: DonorRanking): Prisma.InputJsonValue {
  return { ...ranking.components, [RATIONALE_KEY]: ranking.rationale } as Prisma.InputJsonValue;
}

export interface DonorCandidateRow {
  score: number;
  components: Prisma.JsonValue;
  evidenceCount: number;
  computedAt: Date;
  donor: { iso: string; name: string };
}

export function toDonorRanking(row: DonorCandidateRow): DonorRanking {
  const raw = asObject(row.components);

  return {
    donorIso: row.donor.iso,
    donorName: row.donor.name,
    score: row.score,
    components: {
      treeProximity: numberAt(raw, 'treeProximity'),
      lexicalSimilarity: numberAt(raw, 'lexicalSimilarity'),
      scriptMatch: numberAt(raw, 'scriptMatch'),
      scriptureWeight: numberAt(raw, 'scriptureWeight'),
      geoProximity: numberAt(raw, 'geoProximity'),
      sharedConcepts: numberAt(raw, 'sharedConcepts'),
    } satisfies DonorComponents,
    evidenceCount: row.evidenceCount,
    rationale:
      typeof raw[RATIONALE_KEY] === 'string'
        ? (raw[RATIONALE_KEY] as string)
        : // Written by a version that predates the key, or hand-edited.
          `${row.donor.name}: cached ranking, rationale not recorded.`,
  };
}

function asObject(value: Prisma.JsonValue): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function numberAt(source: Record<string, unknown>, key: string): number {
  const value = source[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}
