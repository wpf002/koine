/**
 * Project list and detail. Read-only, and shaped for the dashboard's first
 * screen: enough to decide which project to open, without a second call.
 */

import { prisma } from '@koine/db';
import { pairDocuments, parseUsfmDocument } from '@koine/usfm/document';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { badRequest, notFound } from '../lib/errors.js';
import {
  MAX_NAME_LENGTH,
  applyVerseText,
  createProjectWithVerses,
  type VerseTextField,
} from '../lib/projects.js';

const IdParams = z.object({ id: z.string().min(1) });

/**
 * A full Bible in USFM is 4 to 5 MB per side. 24 MB covers a source and a draft
 * with headroom for heavy markup, and stays far below what would let one
 * request exhaust the process.
 */
const IMPORT_BODY_LIMIT_BYTES = 24 * 1024 * 1024;
const TEXT_BODY_LIMIT_BYTES = 12 * 1024 * 1024;

const ImportBody = z
  .object({
    name: z.string().trim().min(1).max(MAX_NAME_LENGTH),
    targetIso: z
      .string()
      .trim()
      .regex(/^[a-z]{3}$/, 'Use a three-letter ISO 639-3 code.'),
    sourceLabel: z.string().trim().min(1).max(MAX_NAME_LENGTH),
    sourceUsfm: z.string().min(1),
    draftUsfm: z.string().min(1),
  })
  .strict();

const DraftBody = z.object({ draftUsfm: z.string().min(1) }).strict();
const RevisionBody = z.object({ revisionUsfm: z.string().min(1) }).strict();

async function loadUsfmOnto(id: string, field: VerseTextField, usfm: string) {
  const project = await prisma.project.findUnique({ where: { id }, select: { id: true } });
  if (!project) throw notFound('Project', id);

  const parsed = parseUsfmDocument(usfm);
  const sourceRefs = new Set(
    (await prisma.verse.findMany({ where: { projectId: id }, select: { ref: true } })).map(
      (verse) => verse.ref,
    ),
  );
  const matched = parsed.verses.filter((verse) => sourceRefs.has(verse.ref));
  if (matched.length === 0) {
    throw badRequest(
      `No ${field === 'draft' ? 'draft' : 'revised'} verse matched a source verse. Check the file covers the project's books.`,
      parsed.warnings,
    );
  }

  const updated = await applyVerseText(
    id,
    field,
    matched.map((verse) => ({ ref: verse.ref, text: verse.text })),
  );
  return { updated, unmatched: parsed.verses.length - matched.length, warnings: parsed.warnings };
}

export const projectRoutes: FastifyPluginAsync = async (app) => {
  app.post('/v1/projects', { bodyLimit: IMPORT_BODY_LIMIT_BYTES }, async (request, reply) => {
    const body = ImportBody.parse(request.body);

    const language = await prisma.language.findUnique({
      where: { iso: body.targetIso },
      select: { id: true },
    });
    if (!language) throw badRequest(`No language with ISO code "${body.targetIso}".`);

    const source = parseUsfmDocument(body.sourceUsfm);
    const draft = parseUsfmDocument(body.draftUsfm);
    if (source.verses.length === 0) {
      throw badRequest(
        'The source file has no verses. Check it is a USFM export.',
        source.warnings,
      );
    }
    const paired = pairDocuments(source.verses, draft.verses);
    const draftedCount = paired.verses.filter((verse) => verse.draft !== null).length;
    if (draftedCount === 0) {
      throw badRequest(
        'No draft verse matched a source verse. Check both files cover the same books.',
      );
    }

    const project = await createProjectWithVerses(
      { name: body.name, sourceLabel: body.sourceLabel, targetLangId: language.id },
      paired.verses,
    );

    reply.code(201);
    return {
      id: project.id,
      verseCount: paired.verses.length,
      draftedCount,
      draftOnly: paired.draftOnly.length,
      warnings: [...source.warnings, ...draft.warnings],
    };
  });

  // Loads a draft into a project that already has its source, which is how a
  // project started from a Ford donor gets its first draft.
  app.put('/v1/projects/:id/draft', { bodyLimit: TEXT_BODY_LIMIT_BYTES }, async (request) => {
    const { id } = IdParams.parse(request.params);
    const body = DraftBody.parse(request.body);
    const loaded = await loadUsfmOnto(id, 'draft', body.draftUsfm);
    return {
      id,
      draftedCount: loaded.updated,
      draftOnly: loaded.unmatched,
      warnings: loaded.warnings,
    };
  });

  // Loads the books a revision has reached. The revision-swap check learns
  // from these verses and flags the rest.
  app.put('/v1/projects/:id/revision', { bodyLimit: TEXT_BODY_LIMIT_BYTES }, async (request) => {
    const { id } = IdParams.parse(request.params);
    const body = RevisionBody.parse(request.body);
    const loaded = await loadUsfmOnto(id, 'revision', body.revisionUsfm);
    return {
      id,
      revisedCount: loaded.updated,
      revisionOnly: loaded.unmatched,
      warnings: loaded.warnings,
    };
  });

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
        sourceTranslationId: true,
        draftTranslationId: true,
        donorLang: { select: { iso: true, name: true } },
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

    // Open counts per latest run, one grouped query for the whole page.
    const latestRunIds = projects.flatMap((project) => project.runs.map((run) => run.id));
    const openByRun = new Map(
      (
        await prisma.finding.groupBy({
          by: ['runId'],
          where: { runId: { in: latestRunIds }, status: 'OPEN' },
          _count: { _all: true },
        })
      ).map((row) => [row.runId, row._count._all]),
    );

    return {
      items: projects.map((project) => {
        const latest = project.runs[0] ?? null;
        return {
          id: project.id,
          name: project.name,
          sourceLabel: project.sourceLabel,
          sourceTranslationId: project.sourceTranslationId,
          draftTranslationId: project.draftTranslationId,
          donorLang: project.donorLang,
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
                  openCount: openByRun.get(latest.id) ?? 0,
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
        sourceTranslationId: true,
        draftTranslationId: true,
        donorLang: { select: { iso: true, name: true } },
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
      sourceTranslationId: project.sourceTranslationId,
      draftTranslationId: project.draftTranslationId,
      donorLang: project.donorLang,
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
