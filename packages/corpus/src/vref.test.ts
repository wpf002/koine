import { describe, expect, it } from 'vitest';

import { alignTranslations, parseAlignedText, describeTranslation } from './ebible.js';
import {
  assertAligned,
  buildRefIndex,
  parseVref,
  splitLines,
  VrefAlignmentError,
  vrefStats,
} from './vref.js';

/**
 * A miniature vref list with the two things that break naive parsers: a blank
 * line and a line that is not a reference at all.
 *
 *   line 1  GEN 1:1
 *   line 2  GEN 1:2
 *   line 3  (blank)
 *   line 4  <not a reference>
 *   line 5  MAT 5:9
 *   line 6  MRK 1:3
 */
const VREF = ['GEN 1:1', 'GEN 1:2', '', 'not-a-reference', 'MAT 5:9', 'MRK 1:3'].join('\n');

describe('splitLines', () => {
  it('drops exactly one trailing newline', () => {
    expect(splitLines('a\nb\n')).toEqual(['a', 'b']);
    expect(splitLines('a\nb')).toEqual(['a', 'b']);
  });

  it('keeps a genuine trailing blank line', () => {
    expect(splitLines('a\nb\n\n')).toEqual(['a', 'b', '']);
  });

  it('treats an empty file as zero lines', () => {
    expect(splitLines('')).toEqual([]);
    expect(splitLines('\n')).toEqual(['']);
  });

  it('normalizes CRLF without changing the line count', () => {
    expect(splitLines('a\r\nb\r\n')).toEqual(['a', 'b']);
  });
});

describe('parseVref', () => {
  it('returns one entry per line, never filtering', () => {
    const entries = parseVref(VREF);
    expect(entries).toHaveLength(6);
    expect(entries).toHaveLength(splitLines(VREF).length);
  });

  it('emits null placeholders for blank and unparseable lines', () => {
    const entries = parseVref(VREF);
    expect(entries[2]).toBeNull();
    expect(entries[3]).toBeNull();
  });

  it('keeps every later reference at its own index despite the gaps', () => {
    const entries = parseVref(VREF);
    expect(entries[0]?.ref).toBe('GEN 1:1');
    expect(entries[1]?.ref).toBe('GEN 1:2');
    expect(entries[4]?.ref).toBe('MAT 5:9');
    expect(entries[5]?.ref).toBe('MRK 1:3');
  });

  it('carries the canonical ordinal through', () => {
    const entries = parseVref(VREF);
    expect(entries[0]!.ordinal).toBeLessThan(entries[4]!.ordinal);
    expect(entries[4]!.ordinal).toBeLessThan(entries[5]!.ordinal);
  });
});

describe('vrefStats', () => {
  it('accounts for every line exactly once', () => {
    const stats = vrefStats(VREF);
    expect(stats.lines).toBe(6);
    expect(stats.parsed + stats.blank + stats.unparseable).toBe(stats.lines);
    expect(stats.parsed).toBe(4);
    expect(stats.blank).toBe(1);
    expect(stats.unparseable).toBe(1);
    expect(stats.samples[0]).toEqual({ line: 4, raw: 'not-a-reference' });
  });
});

describe('buildRefIndex', () => {
  it('maps references to their line numbers, skipping placeholders', () => {
    const index = buildRefIndex(parseVref(VREF));
    expect(index.get('GEN 1:1')).toBe(0);
    expect(index.get('MAT 5:9')).toBe(4);
    expect(index.size).toBe(4);
  });
});

describe('assertAligned', () => {
  it('accepts a translation with the same number of lines', () => {
    const vrefs = parseVref(VREF);
    expect(() => assertAligned(vrefs, '1\n2\n3\n4\n5\n6\n')).not.toThrow();
  });

  it('refuses a translation with a different number of lines', () => {
    const vrefs = parseVref(VREF);
    expect(() => assertAligned(vrefs, '1\n2\n3\n')).toThrow(VrefAlignmentError);
  });
});

// ---------------------------------------------------------------------------
// The invariant this whole format rests on.
// ---------------------------------------------------------------------------

describe('line alignment', () => {
  /**
   * The failure this guards against: a translation that lacks a verse encodes
   * it as an EMPTY LINE, not a missing line. If a parser drops the empty line
   * instead of skipping it in place, every reference after it shifts by one
   * and the corpus stays superficially valid — Genesis 1:2 filed as Genesis
   * 1:1, all the way to Revelation, with nothing to notice it.
   */
  it('a verse absent from a translation does not shift later references', () => {
    const vrefs = parseVref(['GEN 1:1', 'GEN 1:2', 'GEN 1:3', 'MAT 5:9'].join('\n'));

    // This translation is missing GEN 1:2 (line 2 is empty).
    const gappy = ['In the beginning.', '', 'Let there be light.', 'Blessed are the peacemakers.'].join('\n');

    const verses = parseAlignedText(vrefs, gappy);

    expect(verses).toHaveLength(3);
    expect(verses.map((v) => v.ref)).toEqual(['GEN 1:1', 'GEN 1:3', 'MAT 5:9']);
    // The critical assertion: line 3's text is still GEN 1:3, not GEN 1:2.
    expect(verses[1]).toEqual({
      ref: 'GEN 1:3',
      ordinal: vrefs[2]!.ordinal,
      text: 'Let there be light.',
    });
    expect(verses[2]!.text).toBe('Blessed are the peacemakers.');
  });

  it('a whitespace-only line counts as absent, not as an empty verse', () => {
    const vrefs = parseVref(['GEN 1:1', 'GEN 1:2', 'GEN 1:3'].join('\n'));
    const verses = parseAlignedText(vrefs, ['one', '   ', 'three'].join('\n'));
    expect(verses.map((v) => v.ref)).toEqual(['GEN 1:1', 'GEN 1:3']);
  });

  it('drops lines whose reference could not be parsed rather than inventing one', () => {
    const vrefs = parseVref(VREF);
    const text = ['a', 'b', 'c', 'd', 'e', 'f'].join('\n');
    const verses = parseAlignedText(vrefs, text);
    expect(verses.map((v) => v.ref)).toEqual(['GEN 1:1', 'GEN 1:2', 'MAT 5:9', 'MRK 1:3']);
    expect(verses.map((v) => v.text)).toEqual(['a', 'b', 'e', 'f']);
  });

  it('refuses to align a translation of the wrong length', () => {
    const vrefs = parseVref(VREF);
    expect(() => parseAlignedText(vrefs, 'a\nb\n')).toThrow(VrefAlignmentError);
  });

  it('aligns two translations by line, so different gaps do not desynchronize them', () => {
    const vrefs = parseVref(['GEN 1:1', 'GEN 1:2', 'GEN 1:3', 'GEN 1:4'].join('\n'));
    // A lacks GEN 1:2; B lacks GEN 1:3. Only 1:1 and 1:4 are in both.
    const a = ['a1', '', 'a3', 'a4'].join('\n');
    const b = ['b1', 'b2', '', 'b4'].join('\n');

    const pairs = alignTranslations(vrefs, a, b);

    expect(pairs).toEqual([
      { ref: 'GEN 1:1', ordinal: vrefs[0]!.ordinal, a: 'a1', b: 'b1', verseCount: 1 },
      { ref: 'GEN 1:4', ordinal: vrefs[3]!.ordinal, a: 'a4', b: 'b4', verseCount: 1 },
    ]);
  });

  describe('bridged verses (<range>)', () => {
    // The corpus writes "<range>" on a verse whose text was merged into an
    // earlier one. It is a structural marker, not scripture. A published
    // Indonesian translation in the corpus carries 714 of them, and treating
    // them as text makes the range head look many times too long while every
    // bridged verse after it looks like a one-word draft.
    const vrefs = parseVref(['GEN 1:1', 'GEN 1:2', 'GEN 1:3', 'GEN 1:4'].join('\n'));

    it('never emits the sentinel as verse text', () => {
      const verses = parseAlignedText(vrefs, ['one', '<range>', '<range>', 'four'].join('\n'));
      expect(verses.map((v) => v.ref)).toEqual(['GEN 1:1', 'GEN 1:4']);
      expect(verses.some((v) => v.text.includes('<range>'))).toBe(false);
    });

    it('merges the other side across the span so the comparison is like-for-like', () => {
      const a = ['a1', 'a2', 'a3', 'a4'].join('\n');
      const b = ['b1', '<range>', '<range>', 'b4'].join('\n');
      const pairs = alignTranslations(vrefs, a, b);

      expect(pairs).toHaveLength(2);
      expect(pairs[0]).toMatchObject({
        ref: 'GEN 1:1',
        a: 'a1 a2 a3',
        b: 'b1',
        mergedSpan: 'GEN 1:1-3',
        verseCount: 3,
      });
      expect(pairs[1]).toMatchObject({ ref: 'GEN 1:4', a: 'a4', b: 'b4', verseCount: 1 });
    });

    it('merges a span on either side', () => {
      const a = ['a1', '<range>', 'a3', 'a4'].join('\n');
      const b = ['b1', 'b2', 'b3', 'b4'].join('\n');
      const pairs = alignTranslations(vrefs, a, b);
      expect(pairs[0]).toMatchObject({ a: 'a1', b: 'b1 b2', verseCount: 2 });
    });

    it('leaves the raw line structure alone when merging is turned off', () => {
      const a = ['a1', 'a2'].join('\n');
      const b = ['b1', '<range>'].join('\n');
      const vs = parseVref(['GEN 1:1', 'GEN 1:2'].join('\n'));
      const pairs = alignTranslations(vs, a, b, { mergeRanges: false });
      // The sentinel is still not text, so 1:2 simply has no pair.
      expect(pairs).toHaveLength(1);
      expect(pairs[0]!.verseCount).toBe(1);
    });

    it('reports the shape of a file so a bad download is visible', () => {
      const shape = describeTranslation(['one', '', '<range>', 'four'].join('\n'));
      expect(shape).toEqual({ lines: 4, text: 2, absent: 1, ranges: 1 });
    });
  });

  it('parses a file whose every line is blank without producing verses', () => {
    const vrefs = parseVref(['GEN 1:1', 'GEN 1:2'].join('\n'));
    expect(parseAlignedText(vrefs, '\n\n')).toEqual([]);
  });
});
