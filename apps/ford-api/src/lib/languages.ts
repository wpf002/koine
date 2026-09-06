/**
 * Loading languages and wordlists in the shapes @koine/ford-core expects.
 *
 * The core is database-free by design — it takes plain `LanguageRecord` and
 * `WordlistItem` values — so this file is the whole of the translation layer,
 * and it is also where the one query that could get expensive is kept honest.
 */

import { prisma } from '@koine/db';
import type { LanguageRecord, ScriptureStatus, WordlistItem } from '@koine/types';
import { notFound } from './errors.js';

/** Exactly the columns LanguageRecord declares. */
export const LANGUAGE_RECORD_SELECT = {
  id: true,
  iso: true,
  name: true,
  family: true,
  ancestry: true,
  script: true,
  latitude: true,
  longitude: true,
  scriptureStatus: true,
  scriptureSource: true,
} as const;

export interface LanguageRow {
  id: string;
  iso: string;
  name: string;
  family: string | null;
  ancestry: string[];
  script: string | null;
  latitude: number | null;
  longitude: number | null;
  scriptureStatus: ScriptureStatus;
  scriptureSource: string | null;
}

export function toLanguageRecord(row: LanguageRow): LanguageRecord {
  return row;
}

export async function findLanguageByIso(iso: string): Promise<LanguageRow> {
  const language = await prisma.language.findUnique({
    where: { iso },
    select: LANGUAGE_RECORD_SELECT,
  });
  if (!language) throw notFound('Language', iso);
  return language;
}

/**
 * How many languages' wordlists are fetched per statement.
 *
 * Small on purpose. The demo set is a dozen languages, but a real Glottolog
 * import is thousands, and `IN (...)` with a few thousand ids returning every
 * row for every one of them is the query that would take this service down.
 * Chunking bounds each result set to roughly (chunk x concepts) rows.
 */
const WORDLIST_LANGUAGE_CHUNK = 25;

/**
 * Load wordlists for several languages at once, keyed by language id.
 *
 * `conceptKeys` is the important argument. Lexical similarity is computed over
 * concepts BOTH languages have a form for, so a donor form for a concept the
 * target lacks cannot move the score by even a rounding error. Restricting the
 * fetch to the target's own concept keys therefore costs nothing in accuracy
 * and turns an unbounded read of the whole wordlist table into
 * (candidates x |target concepts|) rows.
 *
 * Passing an empty set is not a degenerate case to guard against — it is the
 * common one. A language with no scripture usually has no digitized wordlist
 * either (Kerinci, the seeded demo target, is exactly this), and for such a
 * target no donor wordlist row can possibly be shared, so the caller can skip
 * the query entirely and let `scoreDonor` fall back to the tree signal, which
 * is what it already does below 20 shared concepts.
 */
export async function loadWordlists(
  languageIds: string[],
  conceptKeys: ReadonlySet<string> | null,
): Promise<Map<string, WordlistItem[]>> {
  const byLanguage = new Map<string, WordlistItem[]>();
  for (const id of languageIds) byLanguage.set(id, []);

  if (languageIds.length === 0) return byLanguage;
  if (conceptKeys !== null && conceptKeys.size === 0) return byLanguage;

  const conceptFilter =
    conceptKeys === null ? {} : { concept: { key: { in: [...conceptKeys] } } };

  for (let offset = 0; offset < languageIds.length; offset += WORDLIST_LANGUAGE_CHUNK) {
    const chunk = languageIds.slice(offset, offset + WORDLIST_LANGUAGE_CHUNK);
    const rows = await prisma.wordlistEntry.findMany({
      where: { languageId: { in: chunk }, ...conceptFilter },
      select: {
        languageId: true,
        form: true,
        ipa: true,
        concept: { select: { key: true } },
      },
    });

    for (const row of rows) {
      const list = byLanguage.get(row.languageId);
      if (!list) continue;
      list.push({ conceptKey: row.concept.key, form: row.form, ipa: row.ipa });
    }
  }

  return byLanguage;
}
