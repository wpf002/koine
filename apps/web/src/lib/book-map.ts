/**
 * Layout math for the book map: where a verse sits along its book's bar.
 */

import type { ProjectMap } from './contracts';

export type MapBook = ProjectMap['books'][number];

export interface BookLayout {
  book: string;
  totalVerses: number;
  /** Chapter start offsets as fractions of the bar, for the divider ticks. */
  chapterStarts: Array<{ chapter: number; offset: number }>;
  /** Fraction of the bar where a verse's slot begins, or null if unknown. */
  position: (chapter: number, verse: number) => number | null;
}

export function layoutBook(entry: MapBook): BookLayout {
  const totalVerses = entry.chapters.reduce((sum, chapter) => sum + chapter.verses, 0);
  const startByChapter = new Map<number, number>();
  let running = 0;
  for (const chapter of entry.chapters) {
    startByChapter.set(chapter.chapter, running);
    running += chapter.verses;
  }

  return {
    book: entry.book,
    totalVerses,
    chapterStarts: entry.chapters.map((chapter) => ({
      chapter: chapter.chapter,
      offset: totalVerses === 0 ? 0 : (startByChapter.get(chapter.chapter) ?? 0) / totalVerses,
    })),
    position: (chapter, verse) => {
      const start = startByChapter.get(chapter);
      if (start === undefined || totalVerses === 0 || verse < 1) return null;
      return (start + verse - 1) / totalVerses;
    },
  };
}

export type Band = 'high' | 'medium' | 'low';

/**
 * Colour bands for a verse's combined confidence. The cut points mirror
 * severityFromScore in @koine/winnow-core, so a red tick on the map and a
 * High badge in the queue mean the same thing; change them together.
 */
export const HIGH_BAND_MIN = 0.75;
export const MEDIUM_BAND_MIN = 0.45;

export function confidenceBand(confidence: number): Band {
  if (confidence >= HIGH_BAND_MIN) return 'high';
  if (confidence >= MEDIUM_BAND_MIN) return 'medium';
  return 'low';
}
