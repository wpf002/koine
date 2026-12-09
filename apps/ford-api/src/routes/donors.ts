/**
 * Donor-language ranking: read the cache, or rebuild it.
 *
 * The scoring itself is entirely in @koine/ford-core. What lives here is the
 * decision of which rows to feed it, which is the only part of the problem
 * that touches a database and the only part that gets expensive.
 */

import { prisma } from '@koine/db';
import { DonorQuerySchema } from '@koine/types';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { toDonorRanking } from '../lib/donors.js';
import { findLanguageByIso } from '../lib/languages.js';
import { computeRanking, recomputeDonorCache } from '../lib/ranking.js';

const IsoParams = z.object({ iso: z.string().min(2).max(16) });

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
    const { computed, cached } = await recomputeDonorCache(target);

    const items = computed.rankings
      .filter((ranking) => query.minScore === undefined || ranking.score >= query.minScore)
      .slice(0, query.limit);

    return reply.status(200).send({
      targetIso: target.iso,
      targetName: target.name,
      source: 'recomputed' as const,
      computedAt: new Date(),
      candidatesConsidered: computed.candidateCount,
      cached,
      items,
    });
  });
};
