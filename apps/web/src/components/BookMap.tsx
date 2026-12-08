/**
 * One bar per book, one tick per flagged verse, placed by position in the
 * book. Clusters show where a draft went wrong in bulk (a chapter skipped, a
 * term changed mid-book), which a ranked list alone hides.
 */

import { confidenceBand, layoutBook, type MapBook } from '@/lib/book-map';
import { cx } from '@/lib/cx';
import styles from './BookMap.module.css';

export interface MapVerse {
  verseId: string;
  ref: string;
  book: string;
  chapter: number;
  verse: number;
  confidence: number;
  open: boolean;
}

const BAND_CLASS = {
  high: styles.high,
  medium: styles.medium,
  low: styles.low,
} as const;

export function BookMap({
  books,
  verses,
  selectedVerseId,
  onSelect,
}: {
  books: MapBook[];
  verses: MapVerse[];
  selectedVerseId: string | null;
  onSelect: (verseId: string) => void;
}) {
  if (books.length === 0) return null;

  return (
    <div className={styles.map} role="group" aria-label="Flagged verses by book">
      {books.map((entry) => {
        const layout = layoutBook(entry);
        const bookVerses = verses.filter((verse) => verse.book === entry.book);
        return (
          <div key={entry.book} className={styles.row}>
            <span className={styles.book}>{entry.book}</span>
            <div className={styles.bar}>
              {layout.chapterStarts.slice(1).map((start) => (
                <span
                  key={start.chapter}
                  className={styles.chapter}
                  style={{ left: `${start.offset * 100}%` }}
                  aria-hidden="true"
                />
              ))}
              {bookVerses.map((verse) => {
                const position = layout.position(verse.chapter, verse.verse);
                if (position === null) return null;
                const width = 100 / Math.max(layout.totalVerses, 1);
                return (
                  <button
                    key={verse.verseId}
                    type="button"
                    className={cx(
                      styles.tick,
                      BAND_CLASS[confidenceBand(verse.confidence)],
                      !verse.open && styles.resolved,
                      verse.verseId === selectedVerseId && styles.selected,
                    )}
                    style={{ left: `${position * 100}%`, width: `max(3px, ${width}%)` }}
                    onClick={() => onSelect(verse.verseId)}
                    aria-label={`${verse.ref}, confidence ${verse.confidence.toFixed(2)}${verse.open ? '' : ', resolved'}`}
                    title={`${verse.ref} · ${verse.confidence.toFixed(2)}`}
                  />
                );
              })}
            </div>
            <span className={styles.count}>{bookVerses.filter((verse) => verse.open).length}</span>
          </div>
        );
      })}
    </div>
  );
}
