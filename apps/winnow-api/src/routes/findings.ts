/**
 * Recording a reviewer's decision on one finding.
 */

import { prisma } from '@koine/db';
import { ReviewFindingSchema } from '@koine/types';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { isRecordNotFound, notFound } from '../lib/errors.js';
import { publicEvidence } from '../lib/findings.js';

const IdParams = z.object({ id: z.string().min(1) });

export const findingRoutes: FastifyPluginAsync = async (app) => {
  app.patch('/v1/findings/:id', async (request) => {
    const { id } = IdParams.parse(request.params);
    const review = ReviewFindingSchema.parse(request.body);

    try {
      const updated = await prisma.finding.update({
        where: { id },
        data: {
          status: review.status,
          // OPEN means nobody has decided yet, so reopening a finding clears
          // the timestamp rather than recording a review that was undone.
          reviewedAt: review.status === 'OPEN' ? null : new Date(),
          // An omitted note clears any previous one. A reviewer changing a
          // verdict without a note should not leave the old justification
          // attached to the new verdict.
          reviewNote: review.note ?? null,
        },
        select: {
          id: true,
          runId: true,
          verseId: true,
          checkType: true,
          severity: true,
          score: true,
          message: true,
          evidence: true,
          status: true,
          reviewedAt: true,
          reviewNote: true,
          verse: { select: { ref: true } },
        },
      });

      return { ...updated, ref: updated.verse.ref, evidence: publicEvidence(updated.evidence) };
    } catch (error) {
      if (isRecordNotFound(error)) throw notFound('Finding', id);
      throw error;
    }
  });
};
