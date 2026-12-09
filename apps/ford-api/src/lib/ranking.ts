/**
 * Donor ranking over the database: which rows to feed @koine/ford-core's
 * `rankDonors`, and rewriting a target's cached candidates.
 *
 * Shared by the donors route and the wordlist import, which must refresh the
 * cache because a new target wordlist changes every lexical score.
 */

import { prisma } from '@koine/db';
import { rankDonors } from '@koine/ford-core';
import type { DonorRanking } from '@koine/types';
import { toComponentsJson } from './donors.js';
import { LANGUAGE_RECORD_SELECT, loadWordlists, toLanguageRecord } from './languages.js';
import type { LanguageRow } from './languages.js';

/** Rows per createMany statement when rewriting a target's cached candidates. */
const CANDIDATE_INSERT_CHUNK = 1_000;

/**
 * The rewrite is a handful of statements, but on a full Glottolog import it is
 * a delete plus several thousand rows, which comfortably exceeds Prisma's
 * five-second interactive-transaction default.
 */
const PERSIST_TIMEOUT_MS = 60_000;
const PERSIST_MAX_WAIT_MS = 10_000;

export interface ComputedRanking {
  rankings: DonorRanking[];
  idByIso: Map<string, string>;
  candidateCount: number;
}

/**
 * Load everything rankDonors needs, and no more.
 *
 * HOW THIS AVOIDS READING THE WHOLE WORDLIST TABLE. Three things, in order of
 * how much they save:
 *
 *   1. Candidates are restricted to languages with something to adapt from
 *      (scriptureStatus != NONE). scoreDonor gives a language with no
 *      scripture a score of zero regardless of how closely related it is, so
 *      loading the rest would be work spent to produce zeros.
 *   2. Donor wordlists are fetched only for the concepts the TARGET has forms
 *      for. Lexical similarity is computed over shared concepts, so a donor
 *      form for a concept the target lacks cannot change the score. When the
 *      target has no wordlist at all — the normal state for a language with
 *      no scripture, and true of the seeded demo target — the set is empty
 *      and no donor wordlist is read at all.
 *   3. What remains is fetched in chunks of languages (see loadWordlists), so
 *      no single statement returns an unbounded result set.
 *
 * The languages themselves are still loaded in full. That is bounded by the
 * number of languages with scripture (a few thousand worldwide, each a small
 * row), not by the wordlist, which is the table that grows without limit.
 */
export async function computeRanking(
  target: LanguageRow,
  options: { limit?: number; minScore?: number },
): Promise<ComputedRanking> {
  const candidates = await prisma.language.findMany({
    where: { scriptureStatus: { not: 'NONE' }, id: { not: target.id } },
    select: LANGUAGE_RECORD_SELECT,
  });

  // The target's own wordlist is one language's worth of rows, so it is read
  // in full; the concept keys it yields are then the filter for everyone else.
  const targetWordlist = (await loadWordlists([target.id], null)).get(target.id) ?? [];
  const targetConcepts = new Set(targetWordlist.map((item) => item.conceptKey));

  const wordlists = await loadWordlists(
    candidates.map((candidate: LanguageRow) => candidate.id),
    targetConcepts,
  );

  const rankings = rankDonors({
    target: toLanguageRecord(target),
    targetWordlist,
    candidates: candidates.map((candidate: LanguageRow) => ({
      language: toLanguageRecord(candidate),
      wordlist: wordlists.get(candidate.id) ?? [],
    })),
    ...(options.limit !== undefined ? { limit: options.limit } : {}),
    ...(options.minScore !== undefined ? { minScore: options.minScore } : {}),
  });

  return {
    rankings,
    idByIso: new Map(candidates.map((candidate: LanguageRow) => [candidate.iso, candidate.id])),
    candidateCount: candidates.length,
  };
}

/** Recompute every candidate for a target and replace its cached rows. */
export async function recomputeDonorCache(
  target: LanguageRow,
): Promise<{ computed: ComputedRanking; cached: number }> {
  const computed = await computeRanking(target, {});

  const now = new Date();
  const rows = computed.rankings.flatMap((ranking) => {
    const donorId = computed.idByIso.get(ranking.donorIso);
    if (donorId === undefined) return [];
    return [
      {
        targetId: target.id,
        donorId,
        score: ranking.score,
        components: toComponentsJson(ranking),
        evidenceCount: ranking.evidenceCount,
        computedAt: now,
      },
    ];
  });

  await prisma.$transaction(
    async (tx) => {
      await tx.donorCandidate.deleteMany({ where: { targetId: target.id } });
      for (let offset = 0; offset < rows.length; offset += CANDIDATE_INSERT_CHUNK) {
        await tx.donorCandidate.createMany({
          data: rows.slice(offset, offset + CANDIDATE_INSERT_CHUNK),
        });
      }
    },
    { timeout: PERSIST_TIMEOUT_MS, maxWait: PERSIST_MAX_WAIT_MS },
  );

  return { computed, cached: rows.length };
}
