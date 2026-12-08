import { describe, expect, it } from 'vitest';

import {
  bestTranslationFor,
  parseCsv,
  parseTranslationList,
  projectVersesFromCorpus,
} from './translations.js';
import { parseVref } from './vref.js';

const LIST = [
  '﻿"languageCode","translationId","languageNameInEnglish","title","shortTitle","description","Redistributable","OTverses","NTverses","DCverses"',
  '"ind","ind","Indonesian","Alkitab","","A ""plain"" text, with commas","True","0","7958","0"',
  '"ind","indayt","Indonesian","Alkitab Yang Terbuka","AYT","line one',
  'line two","True","23145","7957","0"',
  '"zlm","zlmKSZI","Malay","Kitab Suci","","","False","","7958",""',
].join('\r\n');

describe('parseCsv', () => {
  it('handles quotes, doubled quotes, embedded newlines and a byte order mark', () => {
    const rows = parseCsv(LIST);
    expect(rows).toHaveLength(3);
    expect(rows[0]?.['languageCode']).toBe('ind');
    expect(rows[0]?.['description']).toBe('A "plain" text, with commas');
    expect(rows[1]?.['description']).toBe('line one\r\nline two');
  });
});

describe('parseTranslationList', () => {
  it('builds corpus file ids and totals verses across testaments', () => {
    const list = parseTranslationList(LIST);
    expect(list.map((entry) => entry.id)).toEqual(['ind-ind', 'ind-indayt', 'zlm-zlmKSZI']);
    expect(list[1]).toMatchObject({ title: 'AYT', verseCount: 31102, redistributable: true });
    expect(list[2]).toMatchObject({ verseCount: 7958, redistributable: false });
  });
});

describe('bestTranslationFor', () => {
  it('picks the fullest translation for the language', () => {
    const list = parseTranslationList(LIST);
    expect(bestTranslationFor(list, 'ind')?.id).toBe('ind-indayt');
    expect(bestTranslationFor(list, 'kvr')).toBeNull();
  });
});

describe('projectVersesFromCorpus', () => {
  const vrefs = parseVref(['MAT 1:1', 'MAT 1:2', 'MAT 1:3', 'MRK 1:1'].join('\n'));
  const source = ['Source one', 'Source two', 'Source three', 'Source mark'].join('\n');

  it('keeps every source verse with an empty draft when there is no draft', () => {
    const verses = projectVersesFromCorpus(vrefs, source, null);
    expect(verses).toHaveLength(4);
    expect(verses[3]).toMatchObject({
      ref: 'MRK 1:1',
      book: 'MRK',
      chapter: 1,
      verse: 1,
      draft: null,
    });
  });

  it('pairs by line, drops verses the draft lacks and merges bridged spans', () => {
    // The trailing newline keeps the fourth line: an empty line means the draft lacks MRK 1:1.
    const draft = ['Draft one and two', '<range>', 'Draft three', ''].join('\n') + '\n';
    const verses = projectVersesFromCorpus(vrefs, source, draft);
    expect(verses.map((verse) => verse.ref)).toEqual(['MAT 1:1', 'MAT 1:3']);
    expect(verses[0]).toMatchObject({
      source: 'Source one Source two',
      draft: 'Draft one and two',
    });
  });
});
