/**
 * The language index: search, page, and open one.
 *
 * @koine/types has no query schema for this list (it is API surface, not a
 * contract shared with the engines), so it is defined here — unlike
 * DonorQuerySchema and ElicitationQuerySchema, which are shared and imported.
 */

import { prisma } from '@koine/db';
import type { Paginated } from '@koine/types';
import { SCRIPTURE_STATUSES } from '@koine/types';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { badRequest, notFound } from '../lib/errors.js';

const IsoParams = z.object({ iso: z.string().min(2).max(16) });

const LanguageQuerySchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  scriptureStatus: z.enum(SCRIPTURE_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().optional(),
});

interface LanguageListItem {
  iso: string;
  glottocode: string | null;
  name: string;
  autonym: string | null;
  family: string | null;
  script: string | null;
  country: string | null;
  speakers: number | null;
  scriptureStatus: string;
  scriptureSource: string | null;
}

export const languageRoutes: FastifyPluginAsync = async (app) => {
  app.get('/v1/languages', async (request) => {
    const query = LanguageQuerySchema.parse(request.query);

    const filters = {
      ...(query.scriptureStatus ? { scriptureStatus: query.scriptureStatus } : {}),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: 'insensitive' as const } },
              { autonym: { contains: query.q, mode: 'insensitive' as const } },
              { iso: { contains: query.q, mode: 'insensitive' as const } },
              { family: { contains: query.q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    // Ordered by name for a human reading the list, but name is not unique, so
    // the cursor carries (name, iso) and the page predicate compares the pair.
    // Paging on name alone would drop languages that share one.
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    const keyset = cursor
      ? { OR: [{ name: { gt: cursor.name } }, { name: cursor.name, iso: { gt: cursor.iso } }] }
      : {};

    const [rows, total] = await Promise.all([
      prisma.language.findMany({
        where: { AND: [filters, keyset] },
        orderBy: [{ name: 'asc' }, { iso: 'asc' }],
        take: query.limit + 1,
        select: {
          iso: true,
          glottocode: true,
          name: true,
          autonym: true,
          family: true,
          script: true,
          country: true,
          speakers: true,
          scriptureStatus: true,
          scriptureSource: true,
        },
      }),
      prisma.language.count({ where: filters }),
    ]);

    const hasMore = rows.length > query.limit;
    const items: LanguageListItem[] = hasMore ? rows.slice(0, query.limit) : rows;
    const last = items[items.length - 1];

    const body: Paginated<LanguageListItem> = {
      items,
      nextCursor: hasMore && last ? encodeCursor({ name: last.name, iso: last.iso }) : null,
      total,
    };
    return body;
  });

  app.get('/v1/languages/:iso', async (request) => {
    const { iso } = IsoParams.parse(request.params);

    const language = await prisma.language.findUnique({
      where: { iso },
      select: {
        id: true,
        iso: true,
        glottocode: true,
        name: true,
        autonym: true,
        family: true,
        ancestry: true,
        script: true,
        region: true,
        country: true,
        latitude: true,
        longitude: true,
        speakers: true,
        scriptureStatus: true,
        scriptureSource: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { wordlist: true, projects: true, donorsForMe: true } },
      },
    });

    if (!language) throw notFound('Language', iso);

    // Entries and concepts are different numbers: the unique key is
    // [languageId, conceptId, form], so one concept can hold several accepted
    // forms. Donor ranking is evidenced by concepts, not entries, so the
    // concept count is the one that belongs next to a donor score.
    const conceptGroups = await prisma.wordlistEntry.groupBy({
      by: ['conceptId'],
      where: { languageId: language.id },
    });

    const { _count, id: _id, ...rest } = language;

    return {
      ...rest,
      wordlistConceptCount: conceptGroups.length,
      wordlistEntryCount: _count.wordlist,
      projectCount: _count.projects,
      donorCandidateCount: _count.donorsForMe,
    };
  });
};

interface LanguageCursor {
  name: string;
  iso: string;
}

function encodeCursor(cursor: LanguageCursor): string {
  return Buffer.from(`${cursor.iso}|${cursor.name}`, 'utf8').toString('base64url');
}

function decodeCursor(raw: string): LanguageCursor {
  // iso first because it cannot contain the separator; a language name can.
  const decoded = Buffer.from(raw, 'base64url').toString('utf8');
  const separator = decoded.indexOf('|');
  if (separator === -1) throw badRequest('The cursor is not a cursor issued by this endpoint.');

  const iso = decoded.slice(0, separator);
  const name = decoded.slice(separator + 1);
  if (iso.length === 0) throw badRequest('The cursor is not a cursor issued by this endpoint.');

  return { name, iso };
}
