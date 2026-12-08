/**
 * The project map: every book's chapter lengths plus the flagged verses of the
 * latest run, so the dashboard can draw where findings cluster without loading
 * 31k verse rows.
 */

import { prisma } from '@koine/db';
import { rollupByVerse } from '@koine/winnow-core';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { notFound } from '../lib/errors.js';
import { latestCompleteRun, toRankedFinding } from '../lib/findings.js';

const IdParams = z.object({ id: z.string().min(1) });

export const mapRoutes: FastifyPluginAsync = async (app) => {
  app.get('/v1/projects/:id/map', async (request) => {
    const { id } = IdParams.parse(request.params);

    const project = await prisma.project.findUnique({ where: { id }, select: { id: true } });
    if (!project) throw notFound('Project', id);

    // Chapter length is the highest verse number present, not a row count, so
    // a missing verse leaves a visible gap instead of shifting the rest left.
    const chapterRows = await prisma.verse.groupBy({
      by: ['book', 'chapter'],
      where: { projectId: id },
      _max: { verse: true, ordinal: true },
      orderBy: [{ _max: { ordinal: 'asc' } }],
    });

    const books: { book: string; chapters: { chapter: number; verses: number }[] }[] = [];
    for (const row of chapterRows) {
      let entry = books.at(-1);
      if (entry?.book !== row.book) {
        entry = { book: row.book, chapters: [] };
        books.push(entry);
      }
      entry.chapters.push({ chapter: row.chapter, verses: row._max.verse ?? 0 });
    }

    const run = await latestCompleteRun(id);
    if (!run) return { runId: null, books, flagged: [] };

    const rows = await prisma.finding.findMany({
      where: { runId: run.id },
      select: {
        verseId: true,
        checkType: true,
        severity: true,
        score: true,
        message: true,
        evidence: true,
        status: true,
        verse: { select: { ref: true, book: true, chapter: true, verse: true } },
      },
    });

    const verseById = new Map(rows.map((row) => [row.verseId, row.verse]));
    const openVerses = new Set(
      rows.filter((row) => row.status === 'OPEN').map((row) => row.verseId),
    );

    const flagged = rollupByVerse(rows.map(toRankedFinding)).flatMap((rollup) => {
      const verse = verseById.get(rollup.verseId);
      if (!verse) return [];
      return [
        {
          verseId: rollup.verseId,
          ref: verse.ref,
          book: verse.book,
          chapter: verse.chapter,
          verse: verse.verse,
          confidence: rollup.confidence,
          checkTypes: rollup.checkTypes,
          open: openVerses.has(rollup.verseId),
        },
      ];
    });

    return { runId: run.id, books, flagged };
  });
};
