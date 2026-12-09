/**
 * The verse-by-verse concept index, loaded from the database once per build.
 *
 * `pnpm db:concept-index` writes about 30k verse rows and 44k occurrence rows
 * for one source translation. They only change when the index is rebuilt, so
 * they are held in memory keyed by translation and build time, and a rebuild
 * is picked up on the next request without a restart.
 */

import { prisma } from '@koine/db';
import type { ConceptOccurrence } from '@koine/ford-core';

export interface LoadedConceptIndex {
  translationId: string;
  builtAt: Date;
  occurrences: ConceptOccurrence[];
  verseTokenCounts: Map<string, number>;
  /** Distinct verses each concept appears in. */
  verseCountByConcept: Map<string, number>;
}

let cached: LoadedConceptIndex | null = null;

/** The most recently built index, or null when none has been built. */
export async function loadConceptIndex(): Promise<LoadedConceptIndex | null> {
  const latest = await prisma.conceptIndex.findFirst({
    orderBy: { builtAt: 'desc' },
    select: { translationId: true, builtAt: true },
  });
  if (!latest) return null;
  if (
    cached &&
    cached.translationId === latest.translationId &&
    cached.builtAt.getTime() === latest.builtAt.getTime()
  ) {
    return cached;
  }

  const [occurrenceRows, verseRows] = await Promise.all([
    prisma.conceptOccurrence.findMany({
      where: { translationId: latest.translationId },
      select: { conceptKey: true, verseRef: true, count: true },
    }),
    prisma.sourceVerseTokens.findMany({
      where: { translationId: latest.translationId },
      select: { verseRef: true, tokenCount: true },
    }),
  ]);

  // Occurrences are unique per (concept, verse), so a row count is a verse count.
  const verseCountByConcept = new Map<string, number>();
  for (const row of occurrenceRows) {
    verseCountByConcept.set(row.conceptKey, (verseCountByConcept.get(row.conceptKey) ?? 0) + 1);
  }

  cached = {
    translationId: latest.translationId,
    builtAt: latest.builtAt,
    occurrences: occurrenceRows,
    verseTokenCounts: new Map(verseRows.map((row) => [row.verseRef, row.tokenCount])),
    verseCountByConcept,
  };
  return cached;
}
