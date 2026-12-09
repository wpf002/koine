import { describe, expect, it } from 'vitest';
import { confidenceBand, layoutBook } from './book-map';

describe('layoutBook', () => {
  const layout = layoutBook({
    book: 'MRK',
    chapters: [
      { chapter: 1, verses: 30 },
      { chapter: 2, verses: 10 },
    ],
  });

  it('sums chapter lengths into the book length', () => {
    expect(layout.totalVerses).toBe(40);
  });

  it('places chapter starts proportionally', () => {
    expect(layout.chapterStarts).toEqual([
      { chapter: 1, offset: 0 },
      { chapter: 2, offset: 0.75 },
    ]);
  });

  it('places a verse after the chapters before it', () => {
    expect(layout.position(1, 1)).toBe(0);
    expect(layout.position(2, 5)).toBe(34 / 40);
  });

  it('returns null for a chapter the project does not contain', () => {
    expect(layout.position(9, 1)).toBeNull();
  });
});

describe('confidenceBand', () => {
  it('uses the same cut points as check severity', () => {
    expect(confidenceBand(0.75)).toBe('high');
    expect(confidenceBand(0.74)).toBe('medium');
    expect(confidenceBand(0.45)).toBe('medium');
    expect(confidenceBand(0.44)).toBe('low');
  });
});
