import { describe, expect, it } from 'vitest';
import { bookIndex, BOOKS, getBook, normalizeBookId } from './books.js';
import {
  containsWord,
  detectScripts,
  findEncodingIssues,
  foldCase,
  formatRef,
  normalizeForCompare,
  parseRef,
  stripUsfm,
  tokenize,
  verseOrdinal,
} from './index.js';

describe('book table', () => {
  it('covers the 66-book Protestant canon in order', () => {
    expect(BOOKS).toHaveLength(66);
    expect(BOOKS[0]!.id).toBe('GEN');
    expect(BOOKS[38]!.id).toBe('MAL');
    expect(BOOKS[39]!.id).toBe('MAT');
    expect(BOOKS.at(-1)!.id).toBe('REV');
  });

  it('has unique ids', () => {
    expect(new Set(BOOKS.map((b) => b.id)).size).toBe(BOOKS.length);
  });

  it('normalizes case and known aliases', () => {
    expect(normalizeBookId('mat')).toBe('MAT');
    expect(normalizeBookId('PSM')).toBe('PSA');
    expect(normalizeBookId('JOH')).toBe('JHN');
    expect(normalizeBookId('NOPE')).toBeNull();
  });

  it('looks up book metadata', () => {
    expect(getBook('psa')?.chapters).toBe(150);
    expect(getBook('OBA')?.testament).toBe('OT');
    expect(getBook('ZZZ')).toBeNull();
  });

  it('returns -1 for an unknown book index rather than throwing', () => {
    expect(bookIndex('ZZZ')).toBe(-1);
  });
});

describe('parseRef', () => {
  it('parses the canonical form', () => {
    expect(parseRef('MAT 5:9')).toMatchObject({ book: 'MAT', chapter: 5, verse: 9, ref: 'MAT 5:9' });
  });

  it('accepts the dotted form the eBible corpus uses', () => {
    expect(parseRef('mat.5.9')?.ref).toBe('MAT 5:9');
  });

  it('normalizes an alias to the canonical reference', () => {
    expect(parseRef('JOH 3:16')?.ref).toBe('JHN 3:16');
  });

  it('returns null on junk rather than throwing, because refs come from user data', () => {
    for (const bad of ['', 'not a ref', 'ZZZ 1:1', 'MAT 0:1', 'MAT 5:0', 'MAT 5']) {
      expect(parseRef(bad)).toBeNull();
    }
  });
});

describe('verseOrdinal', () => {
  it('orders across books, chapters and verses', () => {
    expect(verseOrdinal('GEN', 1, 1)).toBeLessThan(verseOrdinal('GEN', 1, 2));
    expect(verseOrdinal('GEN', 1, 31)).toBeLessThan(verseOrdinal('GEN', 2, 1));
    expect(verseOrdinal('MAL', 4, 6)).toBeLessThan(verseOrdinal('MAT', 1, 1));
  });

  it('sorts a shuffled set back into canonical order', () => {
    const refs = ['REV 22:21', 'GEN 1:1', 'JHN 3:16', 'PSA 23:1', 'MAT 1:1'];
    const sorted = refs
      .map((r) => parseRef(r)!)
      .sort((a, b) => a.ordinal - b.ordinal)
      .map((r) => r.ref);
    expect(sorted).toEqual(['GEN 1:1', 'PSA 23:1', 'MAT 1:1', 'JHN 3:16', 'REV 22:21']);
  });

  it('is -1 for an unknown book', () => {
    expect(verseOrdinal('ZZZ', 1, 1)).toBe(-1);
  });
});

describe('formatRef', () => {
  it('normalizes the book id', () => {
    expect(formatRef('joh', 3, 16)).toBe('JHN 3:16');
  });
});

describe('stripUsfm', () => {
  it('removes verse and paragraph markers', () => {
    expect(stripUsfm('\\p \\v 1 In the beginning')).toBe('In the beginning');
  });

  it('drops footnote content entirely, because a footnote is not the verse', () => {
    const input = '\\v 3 And God said\\f + \\ft Or: spoke.\\f* let there be light';
    expect(stripUsfm(input)).toBe('And God said let there be light');
  });

  it('drops cross references entirely', () => {
    expect(stripUsfm('the stone\\x - \\xo 1:2 \\xt Ps 118:22\\x* was rejected')).toBe(
      'the stone was rejected',
    );
  });

  it('keeps the content of character-level markers', () => {
    expect(stripUsfm('\\v 1 The \\nd Lord\\nd* is my \\add own\\add* shepherd')).toBe(
      'The Lord is my own shepherd',
    );
  });

  it('collapses the whitespace it leaves behind', () => {
    expect(stripUsfm('\\v 1    spaced     out   ')).toBe('spaced out');
  });

  it('consumes the number that belongs to a verse or chapter marker', () => {
    expect(stripUsfm('\\c 3 \\v 16 For God so loved')).toBe('For God so loved');
    expect(stripUsfm('\\v 1-2 A bridged verse')).toBe('A bridged verse');
    expect(stripUsfm('\\v 5a A partial verse')).toBe('A partial verse');
  });

  it('does not eat a digit that is part of the text', () => {
    expect(stripUsfm('\\v 1 He was 40 days in the wilderness')).toBe(
      'He was 40 days in the wilderness',
    );
  });
});

describe('tokenize', () => {
  it('splits Latin text on punctuation', () => {
    expect(tokenize('In the beginning, God created.')).toEqual([
      'In',
      'the',
      'beginning',
      'God',
      'created',
    ]);
  });

  it('keeps internal apostrophes and hyphens together', () => {
    expect(tokenize("don't co-operate")).toEqual(["don't", 'co-operate']);
  });

  it('handles non-Latin scripts', () => {
    expect(tokenize('በመጀመሪያ እግዚአብሔር')).toHaveLength(2);
    expect(tokenize('मैंने देखा')).toHaveLength(2);
  });

  it('returns an empty array rather than [""] for empty input', () => {
    expect(tokenize('')).toEqual([]);
    expect(tokenize('   ,,, ')).toEqual([]);
  });
});

describe('foldCase and normalizeForCompare', () => {
  it('strips diacritics and case', () => {
    expect(foldCase('Éphöd')).toBe('ephod');
  });

  it('collapses whitespace as well', () => {
    expect(normalizeForCompare('  The   LORD  ')).toBe('the lord');
  });
});

describe('containsWord', () => {
  it('matches a whole token regardless of case or diacritics', () => {
    expect(containsWord('Perjanjián Tuhan', 'perjanjian')).toBe(true);
  });

  it('matches a short inflectional suffix', () => {
    expect(containsWord('perjanjiannya itu', 'perjanjian')).toBe(true);
  });

  it('does not match an unrelated longer word that merely shares a prefix', () => {
    expect(containsWord('perjanjianisasikan', 'perjanjian')).toBe(false);
  });

  it('does not match a different word', () => {
    expect(containsWord('kontrak itu', 'perjanjian')).toBe(false);
  });

  it('matches multi-word phrases', () => {
    expect(containsWord('the son of man came', 'son of man')).toBe(true);
  });

  it('is false for an empty needle rather than trivially true', () => {
    expect(containsWord('anything', '')).toBe(false);
    expect(containsWord('anything', '   ')).toBe(false);
  });
});

describe('detectScripts', () => {
  it('identifies single scripts', () => {
    expect(detectScripts('hello')).toEqual(['Latn']);
    expect(detectScripts('Здравствуйте')).toEqual(['Cyrl']);
    expect(detectScripts('በመጀመሪያ')).toEqual(['Ethi']);
  });

  it('reports every script present in mixed text', () => {
    expect(detectScripts('hello Здравствуйте')).toEqual(['Latn', 'Cyrl']);
  });

  it('finds nothing in digits and punctuation', () => {
    expect(detectScripts('123 — ...')).toEqual([]);
  });
});

describe('findEncodingIssues', () => {
  it('flags a replacement character as mojibake', () => {
    const issues = findEncodingIssues('perjanjian� itu');
    expect(issues.map((i) => i.kind)).toContain('replacement-character');
  });

  it('flags a byte order mark', () => {
    expect(findEncodingIssues('﻿In the beginning').map((i) => i.kind)).toContain(
      'byte-order-mark',
    );
  });

  it('flags control characters with their code point', () => {
    const issues = findEncodingIssues('badtext');
    const control = issues.find((i) => i.kind === 'control-character');
    expect(control?.detail).toBe('U+0007');
  });

  it('flags mixed scripts', () => {
    expect(findEncodingIssues('hello Здравствуйте').map((i) => i.kind)).toContain('mixed-script');
  });

  it('is silent on clean single-script text', () => {
    expect(findEncodingIssues('Inilah permulaan kabar baik')).toEqual([]);
  });

  it('does not flag ordinary newlines or tabs as corruption', () => {
    expect(findEncodingIssues('line one\nline two\tindented')).toEqual([]);
  });
});
