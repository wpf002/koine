/**
 * The review queue as a spreadsheet, out and back.
 *
 * The download is the latest complete run in queue order. The upload is that
 * same file after a reviewer filled in the verdict column offline; it writes
 * each verdict to its finding, so the judgements count toward human precision
 * exactly as if they had been made in the queue.
 */

import { parseCsv } from '@koine/corpus';
import { prisma } from '@koine/db';
import {
  findingsToCsv,
  missingJudgedColumns,
  parseJudgedFindings,
  type JudgedRow,
} from '@koine/winnow-core';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { badRequest, notFound } from '../lib/errors.js';
import { latestCompleteRun } from '../lib/findings.js';

const IdParams = z.object({ id: z.string().min(1) });

/**
 * A whole-Bible run exports a few thousand rows of about 200 bytes each; 8 MB
 * leaves room for long review notes.
 */
const VERDICTS_BODY_LIMIT_BYTES = 8 * 1024 * 1024;
/** Enough to fix a bad file without echoing the whole of it back. */
const MAX_REJECTIONS_RETURNED = 50;

const VerdictsBody = z.strictObject({ csv: z.string().min(1).max(VERDICTS_BODY_LIMIT_BYTES) });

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
            id: true,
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

  app.post(
    '/v1/projects/:id/verdicts',
    { bodyLimit: VERDICTS_BODY_LIMIT_BYTES },
    async (request, reply) => {
      const { id } = IdParams.parse(request.params);
      const { csv } = VerdictsBody.parse(request.body);
      const project = await prisma.project.findUnique({ where: { id }, select: { id: true } });
      if (!project) throw notFound('Project', id);

      const records = parseCsv(csv);
      const firstRecord = records[0];
      if (!firstRecord) throw badRequest('The file has a header but no rows.');
      const missing = missingJudgedColumns(Object.keys(firstRecord));
      if (missing.length > 0) throw badRequest(`Missing column: ${missing.join(', ')}.`);

      const parsed = parseJudgedFindings(records);
      const current = await prisma.finding.findMany({
        where: { id: { in: parsed.judged.map((row) => row.findingId) }, run: { projectId: id } },
        select: { id: true, status: true, reviewNote: true },
      });
      const currentById = new Map(current.map((finding) => [finding.id, finding]));

      const rejected = [...parsed.rejected];
      const changed: JudgedRow[] = [];
      let unchanged = 0;
      for (const row of parsed.judged) {
        const finding = currentById.get(row.findingId);
        if (!finding) {
          rejected.push({ row: row.row, reason: 'No such finding in this project.' });
        } else if (finding.status === row.status && finding.reviewNote === row.reviewNote) {
          // Left alone so re-sending a file does not move reviewedAt.
          unchanged++;
        } else {
          changed.push(row);
        }
      }
      rejected.sort((a, b) => a.row - b.row);

      const reviewedAt = new Date();
      const updated = await prisma.$transaction(
        changed.map((row) =>
          prisma.finding.update({
            where: { id: row.findingId },
            data: { status: row.status, reviewNote: row.reviewNote, reviewedAt },
            select: { id: true, status: true, reviewNote: true, reviewedAt: true },
          }),
        ),
      );

      return reply.status(200).send({
        applied: updated.length,
        unchanged,
        blank: parsed.blank,
        rejectedCount: rejected.length,
        rejected: rejected.slice(0, MAX_REJECTIONS_RETURNED),
        updated,
      });
    },
  );
};
