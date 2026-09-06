/**
 * Donor-language ranking: read the cache, or rebuild it.
 *
 * The scoring itself is entirely in @koine/ford-core. What lives here is the
 * decision of which rows to feed it, which is the only part of the problem
 * that touches a database and the only part that gets expensive.
 */

import { prisma } from '@koine/db';
import type { DonorRanking } from '@koine/types';
import { DonorQuerySchema } from '@koine/types';
import { rankDonors } from '@koine/ford-core';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { toComponentsJson, toDonorRanking } from '../lib/donors.js';
import {
  LANGUAGE_RECORD_SELECT,
  findLanguageByIso,
  loadWordlists,
  toLanguageRecord,
} from '../lib/languages.js';
import type { LanguageRow } from '../lib/languages.js';

const IsoParams = z.object({ iso: z.string().min(2).max(16) });

/** Rows per createMany statement when rewriting a target's cached candidates. */
const CANDIDATE_INSERT_CHUNK = 1_000;

/**
 * The rewrite is a handful of statements, but on a full Glottolog import it is
 * a delete plus several thousand rows, which comfortably exceeds Prisma's
 * five-second interactive-transaction default.
 */
const PERSIST_TIMEOUT_MS = 60_000;

export const donorRoutes: FastifyPluginAsync = async (app) => {
  app.get('/v1/languages/:iso/donors', async (request) => {
    const { iso } = IsoParams.parse(request.params);
    const query = DonorQuerySchema.parse(request.query);

    const target = await findLanguageByIso(iso);

    // Existence of the cache is checked before the filters are applied: a
    // minScore that happens to exclude every cached row means "no good
    // donors", not "not computed yet", and must not trigger a recompute.
    const cachedCount = await prisma.donorCandidate.count({ where: { targetId: target.id } });

    if (cachedCount > 0) {
      const rows = await prisma.donorCandidate.findMany({
        where: {
          targetId: target.id,
          ...(query.minScore !== undefined ? { score: { gte: query.minScore } } : {}),
        },
        orderBy: [{ score: 'desc' }, { donorId: 'asc' }],
        take: query.limit,
        select: {
          score: true,
          components: true,
          evidenceCount: true,
          computedAt: true,
          donor: { select: { iso: true, name: true } },
        },
      });

      return {
        targetIso: target.iso,
        targetName: target.name,
        source: 'cache' as const,
        computedAt: rows[0]?.computedAt ?? null,
        candidatesConsidered: cachedCount,
        items: rows.map(toDonorRanking),
      };
    }

    // Nothing cached. Computing inline keeps the endpoint useful on a fresh
    // database without making the caller discover a separate recompute call
    // first; the result is deliberately not written, so a read stays a read.
    const computed = await computeRanking(target, {
      limit: query.limit,
      ...(query.minScore !== undefined ? { minScore: query.minScore } : {}),
    });

    return {
      targetIso: target.iso,
      targetName: target.name,
      source: 'computed' as const,
      computedAt: new Date(),
      candidatesConsidered: computed.candidateCount,
      items: computed.rankings,
    };
  });

  app.post('/v1/languages/:iso/donors/recompute', async (request, reply) => {
    const { iso } = IsoParams.parse(request.params);
    const query = DonorQuerySchema.parse(request.query);

    const target = await findLanguageByIso(iso);

    // No limit and no minScore: the cache holds every eligible candidate, so
    // a later request with a different threshold is answered from it rather
    // than by recomputing. The query parameters shape the response only.
    const computed = await computeRanking(target, {});

    const now = new Date();
    const rows = computed.rankings.flatMap((ranking) => {
      const donorId = computed.idByIso.get(ranking.donorIso);
      // rankDonors only ever returns candidates it was given, so this cannot
      // miss; the guard exists so a future caller cannot write an orphan row.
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

    // Replace rather than upsert. A recompute produces the COMPLETE candidate
    // set for this target, so deleting the target's rows and inserting the
    // fresh ones is both exactly correct — no stale row can survive, including
    // one for a language that has since lost its scripture status — and two
    // statements per chunk instead of one round trip per candidate. The
    // transaction is what makes it safe: a reader either sees the old ranking
    // or the new one, never an empty table.
    await prisma.$transaction(
      async (tx) => {
        await tx.donorCandidate.deleteMany({ where: { targetId: target.id } });

        for (let offset = 0; offset < rows.length; offset += CANDIDATE_INSERT_CHUNK) {
          await tx.donorCandidate.createMany({
            data: rows.slice(offset, offset + CANDIDATE_INSERT_CHUNK),
          });
        }
      },
      { timeout: PERSIST_TIMEOUT_MS, maxWait: 10_000 },
    );

    const items = computed.rankings
      .filter((ranking) => query.minScore === undefined || ranking.score >= query.minScore)
      .slice(0, query.limit);

    return reply.status(200).send({
      targetIso: target.iso,
      targetName: target.name,
      source: 'recomputed' as const,
      computedAt: new Date(),
      candidatesConsidered: computed.candidateCount,
      cached: rows.length,
      items,
    });
  });
};

interface ComputedRanking {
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
async function computeRanking(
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
