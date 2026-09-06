/**
 * Project list and detail. Read-only, and shaped for the dashboard's first
 * screen: enough to decide which project to open, without a second call.
 */

import { prisma } from '@koine/db';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { notFound } from '../lib/errors.js';

const IdParams = z.object({ id: z.string().min(1) });

export const projectRoutes: FastifyPluginAsync = async (app) => {
  app.get('/v1/projects', async () => {
    // The latest run is fetched as a `take: 1` relation rather than a second
    // query per project: Prisma issues one extra statement for the whole page,
    // not one per row.
    const projects = await prisma.project.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        sourceLabel: true,
        createdAt: true,
        updatedAt: true,
        targetLang: { select: { iso: true, name: true, scriptureStatus: true } },
        _count: { select: { verses: true, terms: true } },
        runs: {
          orderBy: { startedAt: 'desc' },
          take: 1,
          select: {
            id: true,
            status: true,
            checksRun: true,
            verseCount: true,
            startedAt: true,
            finishedAt: true,
            error: true,
            _count: { select: { findings: true } },
          },
        },
      },
    });

    return {
      items: projects.map((project) => {
        const latest = project.runs[0] ?? null;
        return {
          id: project.id,
          name: project.name,
          sourceLabel: project.sourceLabel,
          targetLang: project.targetLang,
          verseCount: project._count.verses,
          termCount: project._count.terms,
          createdAt: project.createdAt,
          updatedAt: project.updatedAt,
          latestRun:
            latest === null
              ? null
              : {
                  id: latest.id,
                  status: latest.status,
                  checksRun: latest.checksRun,
                  verseCount: latest.verseCount,
                  findingCount: latest._count.findings,
                  startedAt: latest.startedAt,
                  finishedAt: latest.finishedAt,
                  error: latest.error,
                },
        };
      }),
    };
  });

  app.get('/v1/projects/:id', async (request) => {
    const { id } = IdParams.parse(request.params);

    const project = await prisma.project.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        sourceLabel: true,
        createdAt: true,
        updatedAt: true,
        targetLang: {
          select: {
            iso: true,
            name: true,
            autonym: true,
            family: true,
            script: true,
            country: true,
            scriptureStatus: true,
          },
        },
        terms: {
          orderBy: { sourceLemma: 'asc' },
          select: { id: true, sourceLemma: true, gloss: true, approved: true, rejected: true },
        },
      },
    });

    if (!project) throw notFound('Project', id);

    // Counted rather than derived from a loaded verse list: a 31k-verse
    // project has no business being materialized to answer "how many".
    const [verseCount, draftedCount, backTranslatedCount] = await prisma.$transaction([
      prisma.verse.count({ where: { projectId: id } }),
      prisma.verse.count({ where: { projectId: id, draft: { not: null } } }),
      prisma.verse.count({ where: { projectId: id, backTrans: { not: null } } }),
    ]);

    return {
      id: project.id,
      name: project.name,
      sourceLabel: project.sourceLabel,
      targetLang: project.targetLang,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      verseCount,
      draftedCount,
      backTranslatedCount,
      termCount: project.terms.length,
      terms: project.terms,
    };
  });
};
