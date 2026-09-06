/**
 * The review queue, and its verse-level counterpart.
 *
 * This is the product. Everything else in Winnow exists so that a consultant
 * with four hours can open this list, work down it, stop when the time runs
 * out, and be confident they saw the worst of the project. That makes two
 * properties non-negotiable:
 *
 *   1. The ordering is stable. A reviewer paging through a queue while a
 *      colleague marks rows reviewed must not skip a row or see one twice, so
 *      pagination is keyset on the full sort key (score desc, id asc) rather
 *      than an offset.
 *   2. The queue is never partial by accident. It reads only from the newest
 *      COMPLETE run; a run still in progress or one that failed halfway has an
 *      arbitrary subset of findings, and showing that as "the queue" would
 *      quietly break the guarantee the ordering is meant to give.
 */

import { prisma } from '@koine/db';
import type { Paginated } from '@koine/types';
import { QueueQuerySchema } from '@koine/types';
import { rollupByVerse } from '@koine/winnow-core';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { notFound } from '../lib/errors.js';
import type { QueueItem } from '../lib/findings.js';
import {
  decodeCursor,
  encodeCursor,
  latestCompleteRun,
  publicEvidence,
  toRankedFinding,
} from '../lib/findings.js';

const IdParams = z.object({ id: z.string().min(1) });

const VersesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(1000).default(100),
});

export const queueRoutes: FastifyPluginAsync = async (app) => {
  app.get('/v1/projects/:id/queue', async (request) => {
    const { id } = IdParams.parse(request.params);
    const query = QueueQuerySchema.parse(request.query);

    await assertProjectExists(id);
    const run = await latestCompleteRun(id);
    // No completed run is not an error — it is a project nobody has checked
    // yet — so it is an empty page, not a 404.
    if (!run) return emptyPage();

    const filters = {
      runId: run.id,
      ...(query.status ? { status: query.status } : {}),
      ...(query.checkType ? { checkType: query.checkType } : {}),
      ...(query.minScore !== undefined ? { score: { gte: query.minScore } } : {}),
    };

    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    const keyset = cursor
      ? {
          OR: [
            { score: { lt: cursor.score } },
            { score: cursor.score, id: { gt: cursor.id } },
          ],
        }
      : {};

    // One extra row decides whether a next page exists without a second count.
    const [rows, total] = await Promise.all([
      prisma.finding.findMany({
        where: { AND: [filters, keyset] },
        orderBy: [{ score: 'desc' }, { id: 'asc' }],
        take: query.limit + 1,
        select: {
          id: true,
          verseId: true,
          checkType: true,
          severity: true,
          status: true,
          score: true,
          message: true,
          evidence: true,
          verse: {
            select: {
              ref: true,
              book: true,
              chapter: true,
              verse: true,
              source: true,
              draft: true,
              backTrans: true,
            },
          },
        },
      }),
      // Counted against the filters but not the cursor: `total` is the size of
      // the whole filtered queue, which is what a progress indicator needs.
      prisma.finding.count({ where: filters }),
    ]);

    const hasMore = rows.length > query.limit;
    const page = hasMore ? rows.slice(0, query.limit) : rows;
    const last = page[page.length - 1];

    const items: QueueItem[] = page.map((row) => ({
      id: row.id,
      verseId: row.verseId,
      ref: row.verse.ref,
      book: row.verse.book,
      chapter: row.verse.chapter,
      verse: row.verse.verse,
      source: row.verse.source,
      draft: row.verse.draft,
      backTrans: row.verse.backTrans,
      checkType: row.checkType,
      severity: row.severity,
      status: row.status,
      score: row.score,
      message: row.message,
      evidence: publicEvidence(row.evidence),
    }));

    const body: Paginated<QueueItem> = {
      items,
      nextCursor: hasMore && last ? encodeCursor({ score: last.score, id: last.id }) : null,
      total,
    };
    return body;
  });

  app.get('/v1/projects/:id/verses', async (request) => {
    const { id } = IdParams.parse(request.params);
    const { limit } = VersesQuerySchema.parse(request.query);

    await assertProjectExists(id);
    const run = await latestCompleteRun(id);
    if (!run) return { runId: null, items: [], total: 0 };

    // rollupByVerse combines one score per check type as independent evidence,
    // so it has to see every finding for a verse — a pre-truncated set would
    // understate confidence for exactly the verses that trip several checks,
    // which are the ones a reviewer most needs at the top. The full set is
    // therefore loaded, but with only the six columns the rollup reads, and
    // only the requested number of rolled-up rows is serialized.
    const rows = await prisma.finding.findMany({
      where: { runId: run.id },
      select: {
        verseId: true,
        checkType: true,
        severity: true,
        score: true,
        message: true,
        evidence: true,
        verse: { select: { ref: true } },
      },
    });

    const rollups = rollupByVerse(rows.map(toRankedFinding));

    return {
      runId: run.id,
      total: rollups.length,
      items: rollups.slice(0, limit),
    };
  });
};

/** Distinguishes "unknown project" (404) from "project with no findings" (empty). */
async function assertProjectExists(id: string): Promise<void> {
  const project = await prisma.project.findUnique({ where: { id }, select: { id: true } });
  if (!project) throw notFound('Project', id);
}

function emptyPage(): Paginated<QueueItem> {
  return { items: [], nextCursor: null, total: 0 };
}
