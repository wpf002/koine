/**
 * Wordlist import: a field team's collected forms for one language.
 *
 * Validation is @koine/ford-core's `parseWordlist`. After the rows land, the
 * language's cached donor ranking is rebuilt, because every lexical score for
 * it was computed against the wordlist it had before.
 */

import { parseCsv } from '@koine/corpus';
import { prisma } from '@koine/db';
import { missingWordlistColumns, parseWordlist } from '@koine/ford-core';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { badRequest } from '../lib/errors.js';
import { findLanguageByIso } from '../lib/languages.js';
import { recomputeDonorCache } from '../lib/ranking.js';

const IsoParams = z.object({ iso: z.string().min(2).max(16) });

/** A wordlist is a few thousand rows at most; 2 MB leaves room for long IPA. */
const WORDLIST_BODY_LIMIT_BYTES = 2 * 1024 * 1024;
const MAX_CSV_LENGTH = WORDLIST_BODY_LIMIT_BYTES;
/** Enough to fix a bad file without echoing the whole of it back. */
const MAX_REJECTIONS_RETURNED = 50;
const UPLOAD_SOURCE = 'upload';

const WordlistBody = z.strictObject({ csv: z.string().min(1).max(MAX_CSV_LENGTH) });

export const wordlistRoutes: FastifyPluginAsync = async (app) => {
  app.post(
    '/v1/languages/:iso/wordlist',
    { bodyLimit: WORDLIST_BODY_LIMIT_BYTES },
    async (request, reply) => {
      const { iso } = IsoParams.parse(request.params);
      const { csv } = WordlistBody.parse(request.body);
      const language = await findLanguageByIso(iso);

      const records = parseCsv(csv);
      const firstRecord = records[0];
      if (!firstRecord) throw badRequest('The file has a header but no rows.');
      const missing = missingWordlistColumns(Object.keys(firstRecord));
      if (missing.length > 0) throw badRequest(`Missing column: ${missing.join(', ')}.`);

      const concepts = await prisma.concept.findMany({ select: { id: true, key: true } });
      const idByKey = new Map(concepts.map((concept) => [concept.key, concept.id]));
      const parsed = parseWordlist(records, new Set(idByKey.keys()));

      const created = await prisma.wordlistEntry.createMany({
        data: parsed.entries.flatMap((entry) => {
          const conceptId = idByKey.get(entry.conceptKey);
          if (conceptId === undefined) return [];
          return [
            {
              languageId: language.id,
              conceptId,
              form: entry.form,
              ipa: entry.ipa,
              source: UPLOAD_SOURCE,
            },
          ];
        }),
        skipDuplicates: true,
      });

      const { cached } = await recomputeDonorCache(language);

      return reply.status(201).send({
        languageIso: language.iso,
        imported: created.count,
        alreadyPresent: parsed.entries.length - created.count,
        duplicates: parsed.duplicates,
        rejectedCount: parsed.rejected.length,
        rejected: parsed.rejected.slice(0, MAX_REJECTIONS_RETURNED),
        donorsCached: cached,
      });
    },
  );
};
