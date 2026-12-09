import { describe, expect, it } from 'vitest';
import { pairDocuments, parseUsfmDocument } from './document.js';

const MARK = [
  '\\id MRK Test export',
  '\\h Mark',
  '\\c 1',
  '\\s1 John prepares the way',
  '\\p',
  '\\v 1 The beginning of the good news',
  'about Jesus.',
  '\\v 2 As it is written\\f + \\fr 1:2 \\ft Some manuscripts\\f* in Isaiah.',
  '\\q1 \\v 3 A voice calling \\v 4 And so John came.',
  '\\c 2',
  '\\v 1-2 A bridged verse.',
].join('\n');

describe('parseUsfmDocument', () => {
  it('reads verses across lines, chapters, and inline verse markers', () => {
    const result = parseUsfmDocument(MARK);
    expect(result.books).toEqual(['MRK']);
    expect(result.verses.map((verse) => verse.ref)).toEqual([
      'MRK 1:1',
      'MRK 1:2',
      'MRK 1:3',
      'MRK 1:4',
      'MRK 2:1',
    ]);
    expect(result.verses[0]?.text).toBe('The beginning of the good news about Jesus.');
  });

  it('drops footnotes and section headings from verse text', () => {
    const result = parseUsfmDocument(MARK);
    expect(result.verses[1]?.text).toBe('As it is written in Isaiah.');
    expect(result.verses.some((verse) => verse.text.includes('prepares'))).toBe(false);
  });

  it('keeps a bridged verse under its first number', () => {
    const result = parseUsfmDocument(MARK);
    expect(result.verses.at(-1)).toMatchObject({ chapter: 2, verse: 1, text: 'A bridged verse.' });
  });

  it('keeps the first of a repeated verse and warns', () => {
    const result = parseUsfmDocument('\\id MRK\n\\c 1\n\\v 1 first\n\\v 1 second');
    expect(result.verses).toHaveLength(1);
    expect(result.verses[0]?.text).toBe('first');
    expect(result.warnings).toEqual(['MRK 1:1 appears more than once; kept the first.']);
  });

  it('handles CR-only line endings', () => {
    const result = parseUsfmDocument('\\id JHN\r\\c 3\r\\v 16 For God so loved');
    expect(result.verses[0]?.ref).toBe('JHN 3:16');
  });

  it('warns when the input has no book id', () => {
    const result = parseUsfmDocument('\\c 1\n\\v 1 orphan');
    expect(result.verses).toEqual([]);
    expect(result.warnings).toContain('No \\id line found; is this a USFM file?');
  });

  it('skips verses under an unknown book id', () => {
    const result = parseUsfmDocument('\\id ZZZ\n\\c 1\n\\v 1 text');
    expect(result.verses).toEqual([]);
    expect(result.warnings[0]).toContain('ZZZ');
  });
});

describe('pairDocuments', () => {
  it('keeps every source verse, nulls untranslated drafts, and reports draft-only refs', () => {
    const source = parseUsfmDocument('\\id MRK\n\\c 1\n\\v 1 one\n\\v 2 two').verses;
    const draft = parseUsfmDocument('\\id MRK\n\\c 1\n\\v 2 dua\n\\v 9 sembilan').verses;
    const result = pairDocuments(source, draft);
    expect(result.verses.map((verse) => [verse.ref, verse.draft])).toEqual([
      ['MRK 1:1', null],
      ['MRK 1:2', 'dua'],
    ]);
    expect(result.draftOnly).toEqual(['MRK 1:9']);
  });
});
