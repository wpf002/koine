/**
 * Projects built from the eBible corpus: two translation ids, or a Ford donor.
 */

import { prisma } from '@koine/db';
import { bestTranslationFor, projectVersesFromCorpus } from '@koine/corpus';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { badRequest } from '../lib/errors.js';
import { MAX_NAME_LENGTH, createProjectWithVerses } from '../lib/projects.js';

const IsoCode = z
  .string()
  .trim()
  .regex(/^[a-z]{3}$/, 'Use a three-letter ISO 639-3 code.');
const TranslationId = z.string().trim().min(1).max(64);

const EBibleImportBody = z
  .object({
    name: z.string().trim().min(1).max(MAX_NAME_LENGTH),
    targetIso: IsoCode,
    sourceTranslationId: TranslationId.optional(),
    draftTranslationId: TranslationId.optional(),
    donorIso: IsoCode.optional(),
  })
  .strict()
  .refine((body) => body.sourceTranslationId || body.donorIso, {
    message: 'Give a source translation id or a donor language.',
    path: ['sourceTranslationId'],
  });

/** Ford shows ten donors a page; fifty leaves room without inviting a full scan. */
const MAX_ISOS_PER_LOOKUP = 50;

const TranslationQuery = z
  .object({
    iso: z
      .string()
      .transform((value) =>
        value
          .split(',')
          .map((code) => code.trim())
          .filter(Boolean),
      )
      .pipe(z.array(IsoCode).min(1).max(MAX_ISOS_PER_LOOKUP)),
  })
  .strict();

async function languageIdFor(iso: string): Promise<string> {
  const language = await prisma.language.findUnique({ where: { iso }, select: { id: true } });
  if (!language) throw badRequest(`No language with ISO code "${iso}".`);
  return language.id;
}

export const ebibleRoutes: FastifyPluginAsync = async (app) => {
  // Which languages have an openly available text to start a project from.
  // Ford's donor table calls this to decide where to offer Start Project.
  app.get('/v1/corpus/translations', async (request) => {
    const { iso } = TranslationQuery.parse(request.query);
    const list = await app.corpus.translationList();
    return {
      items: iso.flatMap((code) => {
        const best = bestTranslationFor(list, code);
        return best
          ? [{ iso: code, id: best.id, title: best.title, verseCount: best.verseCount }]
          : [];
      }),
    };
  });

  app.post('/v1/projects/ebible', async (request, reply) => {
    const body = EBibleImportBody.parse(request.body);
    const targetLangId = await languageIdFor(body.targetIso);
    const donorLangId = body.donorIso ? await languageIdFor(body.donorIso) : null;

    const list = await app.corpus.translationList();
    const source = body.sourceTranslationId
      ? list.find((entry) => entry.id === body.sourceTranslationId)
      : bestTranslationFor(list, body.donorIso!);
    if (!source) {
      throw badRequest(
        body.sourceTranslationId
          ? `"${body.sourceTranslationId}" is not in the eBible corpus translation list.`
          : `The eBible corpus has no translation in "${body.donorIso}".`,
      );
    }

    const [vrefs, sourceText, draftText] = await Promise.all([
      app.corpus.vrefs(),
      app.corpus.translation(source.id),
      body.draftTranslationId ? app.corpus.translation(body.draftTranslationId) : null,
    ]);
    const verses = projectVersesFromCorpus(vrefs, sourceText, draftText);
    if (verses.length === 0) {
      throw badRequest('The source and draft share no verses. Pick translations that overlap.');
    }

    const project = await createProjectWithVerses(
      {
        name: body.name,
        targetLangId,
        donorLangId,
        sourceLabel: source.title,
        sourceTranslationId: source.id,
        draftTranslationId: body.draftTranslationId ?? null,
      },
      verses,
    );

    reply.code(201);
    return {
      id: project.id,
      verseCount: verses.length,
      draftedCount: verses.filter((verse) => verse.draft !== null).length,
      draftOnly: 0,
      warnings: [],
      sourceTranslationId: source.id,
    };
  });
};
