/**
 * Project statistics, including the number that justifies the whole product.
 */

import { prisma } from '@koine/db';
import { humanPrecision } from '@koine/winnow-core';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { notFound } from '../lib/errors.js';
import { latestCompleteRun } from '../lib/findings.js';

const IdParams = z.object({ id: z.string().min(1) });

/**
 * The share of total finding weight a reviewer is aiming to cover.
 *
 * 80% is a convention, not a discovery. It is stated as a constant so the
 * number in the response is traceable to something rather than being a magic
 * literal buried in a loop.
 */
const COVERAGE_TARGET = 0.8;

export const statsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/v1/projects/:id/stats', async (request) => {
    const { id } = IdParams.parse(request.params);

    const project = await prisma.project.findUnique({ where: { id }, select: { id: true } });
    if (!project) throw notFound('Project', id);

    const run = await latestCompleteRun(id);
    if (!run) {
      return {
        runId: null,
        totalFindings: 0,
        byCheckType: [],
        bySeverity: [],
        byStatus: [],
        versesToReview80: 0,
        triage: emptyTriage(),
        humanPrecision: humanPrecision([]),
      };
    }

    const [byCheckType, bySeverity, byStatus, scored] = await Promise.all([
      prisma.finding.groupBy({ by: ['checkType'], where: { runId: run.id }, _count: { _all: true } }),
      prisma.finding.groupBy({ by: ['severity'], where: { runId: run.id }, _count: { _all: true } }),
      prisma.finding.groupBy({ by: ['status'], where: { runId: run.id }, _count: { _all: true } }),
      // Two small columns per finding. Postgres can aggregate counts but not a
      // running total against a threshold, and a window function would need
      // raw SQL; at two numbers a row this is cheap even for a whole Bible.
      prisma.finding.findMany({
        where: { runId: run.id },
        orderBy: [{ score: 'desc' }, { id: 'asc' }],
        select: { score: true, verseId: true, checkType: true, status: true },
      }),
    ]);

    const triage = triagePayoff(scored);

    return {
      runId: run.id,
      runStartedAt: run.startedAt,
      runFinishedAt: run.finishedAt,
      verseCount: run.verseCount,
      totalFindings: scored.length,
      byCheckType: byCheckType
        .map((row) => ({ checkType: row.checkType, count: row._count._all }))
        .sort((a, b) => b.count - a.count),
      bySeverity: bySeverity.map((row) => ({ severity: row.severity, count: row._count._all })),
      byStatus: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
      // Hoisted to the top level because it is the number the dashboard puts
      // on the screen; `triage` below is the working that produced it.
      versesToReview80: triage.versesToReview80,
      triage,
      // Same order as the queue, so depth N means the first N rows a
      // reviewer saw.
      humanPrecision: humanPrecision(scored),
    };
  });
};

interface TriagePayoff {
  /**
   * How many queue rows a reviewer must read, from the top down, before the
   * scores they have seen add up to 80% of the run's total finding weight.
   *
   * THE CALCULATION, precisely:
   *   weight(f)     = f.score, the queue priority written by prioritize() —
   *                   a 0..1 claim that this finding is a real problem,
   *                   already nudged by whether other checks agree about the
   *                   same verse.
   *   totalWeight   = the sum of weight(f) over every finding in the run.
   *   Sort findings by score descending (id ascending to break ties, so the
   *   answer is deterministic), accumulate, and report the smallest k whose
   *   running total reaches COVERAGE_TARGET * totalWeight.
   *
   * WHAT IT MEANS. Findings are not equally worth reading; the queue is
   * ordered so the ones most likely to be real problems come first. If the
   * top 400 of 3,000 rows carry 80% of the weight, a consultant who reads 400
   * rows has seen four fifths of what the run thinks is wrong. That ratio —
   * `share`, below — is the entire argument for triage over reading a
   * project front to back, and it is reported rather than asserted so a
   * sceptical consultant can check it against their own experience.
   *
   * The name says "verses" because the reviewer's unit of work is a verse:
   * every row pins one. Several rows can pin the same verse, so
   * `distinctVerses` is the honest count of verses actually opened, and it is
   * always less than or equal to this number.
   */
  versesToReview80: number;
  /** Distinct verses touched by those rows. The real number of verses opened. */
  distinctVerses: number;
  /** versesToReview80 as a share of all findings. Lower is a bigger payoff. */
  share: number;
  totalWeight: number;
  /** The weight those rows account for. Reaches or just exceeds the target. */
  coveredWeight: number;
  coverageTarget: number;
}

function triagePayoff(findings: Array<{ score: number; verseId: string }>): TriagePayoff {
  const totalWeight = findings.reduce((sum, f) => sum + f.score, 0);
  if (findings.length === 0 || totalWeight === 0) return emptyTriage();

  const target = COVERAGE_TARGET * totalWeight;
  const verses = new Set<string>();
  let covered = 0;
  let read = 0;

  for (const finding of findings) {
    read++;
    covered += finding.score;
    verses.add(finding.verseId);
    if (covered >= target) break;
  }

  return {
    versesToReview80: read,
    distinctVerses: verses.size,
    share: Number((read / findings.length).toFixed(4)),
    totalWeight: Number(totalWeight.toFixed(4)),
    coveredWeight: Number(covered.toFixed(4)),
    coverageTarget: COVERAGE_TARGET,
  };
}

function emptyTriage(): TriagePayoff {
  return {
    versesToReview80: 0,
    distinctVerses: 0,
    share: 0,
    totalWeight: 0,
    coveredWeight: 0,
    coverageTarget: COVERAGE_TARGET,
  };
}
