/**
 * Creating a project with its verses, shared by the USFM and eBible imports.
 */

import { Prisma, prisma } from '@koine/db';

/**
 * Verses go in as chunked `createMany` calls inside one transaction, so a
 * failed import leaves no half-loaded project. A whole Bible is 31k rows, which
 * takes a few seconds; Prisma's 5-second transaction default is too tight.
 */
const VERSE_INSERT_CHUNK = 5_000;
const IMPORT_TIMEOUT_MS = 120_000;

export const MAX_NAME_LENGTH = 120;

export interface NewProject {
  name: string;
  targetLangId: string;
  sourceLabel: string;
  donorLangId?: string | null;
  sourceTranslationId?: string | null;
  draftTranslationId?: string | null;
}

export interface NewVerse {
  ref: string;
  book: string;
  chapter: number;
  verse: number;
  ordinal: number;
  source: string;
  draft: string | null;
}

export async function createProjectWithVerses(
  project: NewProject,
  verses: readonly NewVerse[],
): Promise<{ id: string }> {
  return prisma.$transaction(
    async (tx) => {
      const created = await tx.project.create({ data: project, select: { id: true } });
      for (let start = 0; start < verses.length; start += VERSE_INSERT_CHUNK) {
        await tx.verse.createMany({
          data: verses
            .slice(start, start + VERSE_INSERT_CHUNK)
            .map((verse) => ({ ...verse, projectId: created.id })),
        });
      }
      return created;
    },
    { timeout: IMPORT_TIMEOUT_MS },
  );
}

/** Per-verse text a USFM upload can write onto an existing project. */
export type VerseTextField = 'draft' | 'revision';

const VERSE_TEXT_COLUMNS: Record<VerseTextField, Prisma.Sql> = {
  draft: Prisma.raw('"draft"'),
  revision: Prisma.raw('"revision"'),
};

/**
 * Write draft or revised text onto an existing project's verses by reference,
 * in one statement. Verses the upload does not mention keep their current
 * text. Returns the number of verses updated.
 */
export async function applyVerseText(
  projectId: string,
  field: VerseTextField,
  rows: ReadonlyArray<{ ref: string; text: string }>,
): Promise<number> {
  if (rows.length === 0) return 0;
  const refs = rows.map((row) => row.ref);
  const texts = rows.map((row) => row.text);
  const column = VERSE_TEXT_COLUMNS[field];
  return prisma.$executeRaw`
    UPDATE "verses" AS v
    SET ${column} = d.text
    FROM unnest(${refs}::text[], ${texts}::text[]) AS d(ref, text)
    WHERE v."projectId" = ${projectId} AND v."ref" = d.ref`;
}
