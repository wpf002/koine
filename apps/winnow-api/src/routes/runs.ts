/**
 * Starting a check run, and reading one back.
 *
 * A run is a foreground request on purpose: the deterministic checks are pure
 * functions over arrays and finish in well under a second even on a whole New
 * Testament, so a job queue would add a moving part and a polling endpoint to
 * buy nothing. The one slow dependency — the ML service — is bounded by its
 * own timeouts and is allowed to be absent.
 */

import { prisma } from '@koine/db';
import type { CheckType, RunRequest, TermRecord, VerseRecord } from '@koine/types';
import { CHECK_TYPES, RunRequestSchema } from '@koine/types';
import { runChecks } from '@koine/winnow-core';
import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { notFound } from '../lib/errors.js';
import { FINDING_INSERT_CHUNK, toFindingRow } from '../lib/findings.js';
import type { QePair } from '../lib/ml.js';

const IdParams = z.object({ id: z.string().min(1) });

/**
 * Ceiling for the whole persist step.
 *
 * The transaction writes findings and flips the run to COMPLETE together, and
 * on a large project that is a handful of chunked `createMany` statements.
 * Prisma's 5-second interactive-transaction default would abort it on any
 * project worth running, so the budget is raised here rather than by splitting
 * the write and risking a run that is COMPLETE with half its findings.
 */
const PERSIST_TIMEOUT_MS = 120_000;

export const runRoutes: FastifyPluginAsync = async (app) => {
  app.post('/v1/projects/:id/runs', async (request, reply) => {
    const { id } = IdParams.parse(request.params);
    // An empty body is the common case ("run everything"), so it is valid.
    const body: RunRequest = RunRequestSchema.parse(request.body ?? {});

    const project = await prisma.project.findUnique({ where: { id }, select: { id: true } });
    if (!project) throw notFound('Project', id);

    const requested: CheckType[] = body.checks ?? [...CHECK_TYPES];

    // The run row is created before any work, not after. A crashed process
    // then leaves a visible RUNNING row rather than no trace at all, and the
    // catch below can mark it FAILED with a reason — which is what the
    // RunStatus enum and the `error` column exist for.
    const run = await prisma.checkRun.create({
      data: { projectId: id, status: 'RUNNING', checksRun: requested },
      select: { id: true, startedAt: true },
    });

    try {
      const [verses, terms] = await Promise.all([loadVerses(id), loadTerms(id)]);
      const semantic = await loadSemanticScores(app, verses, requested);

      const result = runChecks(
        { verses, terms, ...(semantic.scores ? { semanticScores: semantic.scores } : {}) },
        { enabled: requested },
      );

      await prisma.$transaction(
        async (tx) => {
          // createMany, chunked, and never read back: a run can produce tens
          // of thousands of findings and nothing in this response needs their
          // ids. The queue endpoint reads them later, paginated.
          for (let offset = 0; offset < result.findings.length; offset += FINDING_INSERT_CHUNK) {
            const chunk = result.findings.slice(offset, offset + FINDING_INSERT_CHUNK);
            await tx.finding.createMany({ data: chunk.map((f) => toFindingRow(run.id, f)) });
          }

          await tx.checkRun.update({
            where: { id: run.id },
            data: {
              status: 'COMPLETE',
              verseCount: result.versesExamined,
              // What actually ran, not what was asked for: a check that threw
              // is recorded as skipped by runChecks, and the run should say so.
              checksRun: result.summary.filter((s) => !s.skipped).map((s) => s.type),
              finishedAt: new Date(),
            },
          });
        },
        { timeout: PERSIST_TIMEOUT_MS, maxWait: 10_000 },
      );

      return reply.status(201).send({
        id: run.id,
        projectId: id,
        status: 'COMPLETE',
        startedAt: run.startedAt,
        versesExamined: result.versesExamined,
        findingCount: result.findings.length,
        semanticScores: { state: semantic.state, scored: semantic.scores?.size ?? 0 },
        checks: result.summary,
      });
    } catch (error) {
      // Best effort: if the database is what failed, this will fail too, and
      // the original error is the one worth propagating.
      await prisma.checkRun
        .update({
          where: { id: run.id },
          data: {
            status: 'FAILED',
            error: error instanceof Error ? error.message : String(error),
            finishedAt: new Date(),
          },
        })
        .catch(() => undefined);
      throw error;
    }
  });

  app.get('/v1/runs/:id', async (request) => {
    const { id } = IdParams.parse(request.params);

    const run = await prisma.checkRun.findUnique({
      where: { id },
      select: {
        id: true,
        projectId: true,
        status: true,
        checksRun: true,
        verseCount: true,
        error: true,
        startedAt: true,
        finishedAt: true,
        project: { select: { name: true } },
        _count: { select: { findings: true } },
      },
    });

    if (!run) throw notFound('Run', id);

    // Aggregated in the database. The counts are the point of this endpoint,
    // and pulling every finding across the wire to length() them would be the
    // slowest possible way to compute a number Postgres already has.
    const [byCheckType, bySeverity, byStatus] = await Promise.all([
      prisma.finding.groupBy({ by: ['checkType'], where: { runId: id }, _count: { _all: true } }),
      prisma.finding.groupBy({ by: ['severity'], where: { runId: id }, _count: { _all: true } }),
      prisma.finding.groupBy({ by: ['status'], where: { runId: id }, _count: { _all: true } }),
    ]);

    return {
      id: run.id,
      projectId: run.projectId,
      projectName: run.project.name,
      status: run.status,
      checksRun: run.checksRun,
      verseCount: run.verseCount,
      findingCount: run._count.findings,
      error: run.error,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      byCheckType: byCheckType
        .map((row) => ({ checkType: row.checkType, count: row._count._all }))
        .sort((a, b) => b.count - a.count),
      bySeverity: bySeverity.map((row) => ({ severity: row.severity, count: row._count._all })),
      byStatus: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
    };
  });
};

/** Exactly the columns VerseRecord declares, so the row is the record. */
function loadVerses(projectId: string): Promise<VerseRecord[]> {
  return prisma.verse.findMany({
    where: { projectId },
    orderBy: { ordinal: 'asc' },
    select: {
      id: true,
      ref: true,
      book: true,
      chapter: true,
      verse: true,
      ordinal: true,
      source: true,
      draft: true,
      backTrans: true,
      revision: true,
    },
  });
}

function loadTerms(projectId: string): Promise<TermRecord[]> {
  return prisma.termEntry.findMany({
    where: { projectId },
    select: { sourceLemma: true, gloss: true, approved: true, rejected: true },
  });
}

/**
 * Result of trying to obtain semantic scores, with the reason attached.
 *
 * The reason is in the run response because "the drift check found nothing"
 * and "the drift check never ran" look identical in a queue, and a reviewer
 * deciding whether to trust an empty SEMANTIC_DRIFT column needs to know
 * which one happened.
 */
interface SemanticScoreResult {
  state: 'used' | 'unavailable' | 'not-requested' | 'disabled' | 'no-back-translations';
  scores: Map<string, number> | null;
}

/**
 * Only pairs with both a draft and a back-translation are worth sending: the
 * drift check ignores anything else, and a project without back-translations
 * (the common case early on) should cost zero network calls.
 */
async function loadSemanticScores(
  app: FastifyInstance,
  verses: VerseRecord[],
  requested: CheckType[],
): Promise<SemanticScoreResult> {
  if (!requested.includes('SEMANTIC_DRIFT')) return { state: 'not-requested', scores: null };
  if (!app.ml.enabled) return { state: 'disabled', scores: null };

  const pairs: QePair[] = [];
  for (const verse of verses) {
    if (!verse.draft?.trim() || !verse.backTrans?.trim()) continue;
    pairs.push({ id: verse.id, source: verse.source, backTranslation: verse.backTrans });
  }
  if (pairs.length === 0) return { state: 'no-back-translations', scores: null };

  const scores = await app.ml.scorePairs(pairs);
  if (scores === null) return { state: 'unavailable', scores: null };

  return { state: 'used', scores };
}
