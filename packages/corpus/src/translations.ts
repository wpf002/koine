/**
 * The eBible corpus translation list, and turning corpus files into project
 * verses.
 *
 * `metadata/translations.csv` names every translation in the corpus. A corpus
 * file is `<languageCode>-<translationId>.txt`, so the list is the only way to
 * answer "which Bible could a team adapt from for language X" without guessing
 * a file name.
 */

import { parseRef } from '@koine/usfm';
import { alignTranslations, parseAlignedText } from './ebible.js';
import type { VrefEntry } from './vref.js';

export interface TranslationMeta {
  /** Corpus file id, e.g. "ind-ind". */
  id: string;
  /** ISO 639-3 code of the translation's language. */
  iso: string;
  languageName: string;
  title: string;
  /** Verses with text across OT, NT and deuterocanon, as the list reports them. */
  verseCount: number;
  redistributable: boolean;
}

/**
 * RFC 4180 CSV: quoted fields may hold commas, doubled quotes and newlines.
 * The translation list uses all three in its description column.
 */
export function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let field = '';
  let row: string[] = [];
  let quoted = false;
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  for (let i = 0; i < body.length; i++) {
    const char = body[i];
    if (quoted) {
      if (char === '"' && body[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && body[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const [header, ...records] = rows;
  if (!header) return [];
  return records
    .filter((record) => record.some((value) => value.length > 0))
    .map((record) => Object.fromEntries(header.map((key, index) => [key, record[index] ?? ''])));
}

function count(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function parseTranslationList(text: string): TranslationMeta[] {
  return parseCsv(text)
    .filter((row) => row['languageCode'] && row['translationId'])
    .map((row) => ({
      id: `${row['languageCode']}-${row['translationId']}`,
      iso: row['languageCode']!,
      languageName: row['languageNameInEnglish'] || row['languageName'] || '',
      title: row['shortTitle'] || row['title'] || row['translationId']!,
      verseCount: count(row['OTverses']) + count(row['NTverses']) + count(row['DCverses']),
      redistributable: row['Redistributable']?.toLowerCase() === 'true',
    }));
}

/**
 * The fullest translation for a language: a team adapts from the most complete
 * text available, and verse count is the one completeness signal the list has.
 */
export function bestTranslationFor(
  list: readonly TranslationMeta[],
  iso: string,
): TranslationMeta | null {
  let best: TranslationMeta | null = null;
  for (const entry of list) {
    if (entry.iso !== iso) continue;
    if (!best || entry.verseCount > best.verseCount) best = entry;
  }
  return best;
}

/** A verse ready to store in a Winnow project. */
export interface ProjectVerse {
  ref: string;
  book: string;
  chapter: number;
  verse: number;
  ordinal: number;
  source: string;
  draft: string | null;
}

function withLocation(ref: string, ordinal: number, source: string, draft: string | null) {
  const parsed = parseRef(ref);
  if (!parsed) return null;
  return {
    ref,
    book: parsed.book,
    chapter: parsed.chapter,
    verse: parsed.verse,
    ordinal,
    source,
    draft,
  };
}

/**
 * Project verses from corpus files. With a draft, only verses both texts carry
 * are kept, and bridged spans are merged on both sides so a merged verse is
 * never compared against a single one. Without a draft every source verse is
 * kept with an empty draft, which is how a project starts before translation.
 */
export function projectVersesFromCorpus(
  vrefs: readonly VrefEntry[],
  sourceText: string,
  draftText: string | null,
): ProjectVerse[] {
  const rows =
    draftText === null
      ? parseAlignedText(vrefs, sourceText, { label: 'source' }).map((verse) =>
          withLocation(verse.ref, verse.ordinal, verse.text, null),
        )
      : alignTranslations(vrefs, sourceText, draftText, { label: 'source and draft' }).map((pair) =>
          withLocation(pair.ref, pair.ordinal, pair.a, pair.b),
        );
  return rows.filter((row): row is ProjectVerse => row !== null);
}
