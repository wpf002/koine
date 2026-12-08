/**
 * The latest complete run's findings as a CSV download, in queue order.
 */

import { prisma } from '@koine/db';
import { findingsToCsv } from '@koine/winnow-core';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { notFound } from '../lib/errors.js';
import { latestCompleteRun } from '../lib/findings.js';

const IdParams = z.object({ id: z.string().min(1) });

/** Project names become file names; anything outside this set is dropped. */
const UNSAFE_FILENAME_CHARS = /[^A-Za-z0-9._-]+/g;
const MAX_FILENAME_LENGTH = 60;

function exportFilename(projectName: string): string {
  const base =
    projectName.replace(UNSAFE_FILENAME_CHARS, '-').slice(0, MAX_FILENAME_LENGTH) || 'project';
  return `${base}-findings.csv`;
}

export const exportRoutes: FastifyPluginAsync = async (app) => {
  app.get('/v1/projects/:id/findings.csv', async (request, reply) => {
    const { id } = IdParams.parse(request.params);
    const project = await prisma.project.findUnique({ where: { id }, select: { name: true } });
    if (!project) throw notFound('Project', id);

    const run = await latestCompleteRun(id);
    const rows = run
      ? await prisma.finding.findMany({
          where: { runId: run.id },
          orderBy: [{ score: 'desc' }, { id: 'asc' }],
          select: {
            checkType: true,
            severity: true,
            score: true,
            message: true,
            status: true,
            reviewNote: true,
            reviewedAt: true,
            verse: { select: { ref: true } },
          },
        })
      : [];

    const csv = findingsToCsv(
      rows.map(({ verse, ...finding }) => ({ ...finding, ref: verse.ref })),
    );
    return reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="${exportFilename(project.name)}"`)
      .send(csv);
  });
};
