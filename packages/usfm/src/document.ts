/**
 * Whole-document USFM reading: turn a Paratext export into verse rows, and
 * pair a source export with a draft export by reference.
 */

import { normalizeBookId } from './books.js';
import { collapseWhitespace, formatRef, stripUsfm, verseOrdinal } from './index.js';

export interface UsfmVerse {
  book: string;
  chapter: number;
  verse: number;
  ordinal: number;
  ref: string;
  text: string;
}

export interface UsfmParseResult {
  verses: UsfmVerse[];
  /** Books seen in `\id` lines, in document order. */
  books: string[];
  /** Human-readable problems that did not stop the parse. */
  warnings: string[];
}

const ID_PATTERN = /^\\id\s+([A-Za-z0-9]{3})/;
const CHAPTER_PATTERN = /^\\c\s+(\d+)/;
// A bridged verse ("\v 3-4") is stored under its first number. The draft and
// the source may bridge differently, and keying on the first verse keeps the
// pair aligned more often than dropping the bridge would.
const VERSE_PATTERN = /\\v\s+(\d+)[a-z]?(?:\s*-\s*\d+[a-z]?)?\s*/g;

/**
 * Parse one or more books of USFM into verses.
 *
 * Text before the first `\v` of a chapter (headings, `\s`, `\p`) is dropped:
 * it is apparatus, not verse content. A verse that repeats within a book keeps
 * its first occurrence and records a warning, because silently overwriting it
 * would hide a real defect in the export.
 */
export function parseUsfmDocument(input: string): UsfmParseResult {
  const verses: UsfmVerse[] = [];
  const books: string[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();

  let book: string | null = null;
  let chapter = 0;
  let current: { verse: number; parts: string[] } | null = null;

  const flush = () => {
    if (current === null || book === null || chapter === 0) return;
    const text = collapseWhitespace(stripUsfm(current.parts.join(' ')));
    const ref = formatRef(book, chapter, current.verse);
    if (seen.has(ref)) {
      warnings.push(`${ref} appears more than once; kept the first.`);
    } else if (text.length > 0) {
      seen.add(ref);
      verses.push({
        book,
        chapter,
        verse: current.verse,
        ordinal: verseOrdinal(book, chapter, current.verse),
        ref,
        text,
      });
    }
    current = null;
  };

  for (const rawLine of input.split(/\r\n|\r|\n/)) {
    const line = rawLine.trim();
    if (line.length === 0) continue;

    const idMatch = ID_PATTERN.exec(line);
    if (idMatch?.[1]) {
      flush();
      const normalized = normalizeBookId(idMatch[1]);
      if (normalized === null) {
        warnings.push(`Unknown book id "${idMatch[1]}"; its verses were skipped.`);
      } else {
        books.push(normalized);
      }
      book = normalized;
      chapter = 0;
      continue;
    }

    const chapterMatch = CHAPTER_PATTERN.exec(line);
    if (chapterMatch?.[1]) {
      flush();
      chapter = Number.parseInt(chapterMatch[1], 10);
      continue;
    }

    if (book === null || chapter === 0) continue;
    readVerseLine(line);
  }
  flush();

  if (books.length === 0) warnings.push('No \\id line found; is this a USFM file?');

  return { verses, books, warnings };

  function readVerseLine(line: string) {
    VERSE_PATTERN.lastIndex = 0;
    let cursor = 0;
    let match: RegExpExecArray | null;
    while ((match = VERSE_PATTERN.exec(line)) !== null) {
      if (current !== null) current.parts.push(line.slice(cursor, match.index));
      flush();
      current = { verse: Number.parseInt(match[1] ?? '0', 10), parts: [] };
      cursor = match.index + match[0].length;
    }
    if (current !== null) current.parts.push(line.slice(cursor));
  }
}

export interface PairedVerse {
  book: string;
  chapter: number;
  verse: number;
  ordinal: number;
  ref: string;
  source: string;
  draft: string | null;
}

export interface PairResult {
  verses: PairedVerse[];
  /** Draft verses with no matching source verse. They cannot be checked. */
  draftOnly: string[];
}

/**
 * Join a source and a draft by reference. Every source verse is kept, with a
 * null draft where the team has not translated it yet; a draft verse with no
 * source is reported rather than kept, because every check compares against
 * the source.
 */
export function pairDocuments(source: UsfmVerse[], draft: UsfmVerse[]): PairResult {
  const draftByRef = new Map(draft.map((verse) => [verse.ref, verse.text]));
  const sourceRefs = new Set(source.map((verse) => verse.ref));

  const verses = source
    .map((verse) => ({
      book: verse.book,
      chapter: verse.chapter,
      verse: verse.verse,
      ordinal: verse.ordinal,
      ref: verse.ref,
      source: verse.text,
      draft: draftByRef.get(verse.ref) ?? null,
    }))
    .sort((a, b) => a.ordinal - b.ordinal);

  const draftOnly = draft.filter((verse) => !sourceRefs.has(verse.ref)).map((verse) => verse.ref);
  return { verses, draftOnly };
}
