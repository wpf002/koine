import { describe, expect, it } from 'vitest';

import {
  buildConceptOccurrences,
  conceptVerseCounts,
  ENGLISH_FUNCTION_WORDS,
  summarizeConceptFrequency,
  type FrequencyVerse,
} from './frequency.js';
import { parseAlignedText } from './ebible.js';
import { parseVref } from './vref.js';

const VERSES: FrequencyVerse[] = [
  { ref: 'GEN 1:2', text: 'The Spirit of God was hovering over the waters.' },
  { ref: 'MAT 24:35', text: 'Heaven and earth will pass away, but my words will not pass away.' },
  { ref: 'PSA 66:12', text: 'Fire and water.' },
];

const LEXICON = {
  water: ['water', 'waters'],
  fire: ['fire'],
  to_pass_away: ['pass away', 'passed away'],
  // Present in the lexicon, absent from this corpus.
  covenant: ['covenant', 'covenants'],
};

const OPTS = { stopwords: ENGLISH_FUNCTION_WORDS };

describe('buildConceptOccurrences', () => {
  it('produces exactly the ConceptOccurrence shape the planner expects', () => {
    const { occurrences } = buildConceptOccurrences(VERSES, LEXICON, OPTS);
    expect(occurrences.length).toBeGreaterThan(0);
    for (const occurrence of occurrences) {
      expect(Object.keys(occurrence).sort()).toEqual(['conceptKey', 'count', 'verseRef']);
      expect(typeof occurrence.conceptKey).toBe('string');
      expect(typeof occurrence.verseRef).toBe('string');
      expect(Number.isInteger(occurrence.count)).toBe(true);
      expect(occurrence.count).toBeGreaterThan(0);
    }
  });

  it('counts occurrences per verse, deterministically ordered', () => {
    const { occurrences } = buildConceptOccurrences(VERSES, LEXICON, OPTS);
    expect(occurrences).toEqual([
      { conceptKey: 'fire', verseRef: 'PSA 66:12', count: 1 },
      { conceptKey: 'to_pass_away', verseRef: 'MAT 24:35', count: 4 },
      { conceptKey: 'water', verseRef: 'GEN 1:2', count: 1 },
      { conceptKey: 'water', verseRef: 'PSA 66:12', count: 1 },
    ]);
  });

  it('counts content tokens per verse, excluding function words', () => {
    const { verseTokenCounts } = buildConceptOccurrences(VERSES, LEXICON, OPTS);
    // spirit, god, hovering, over, waters
    expect(verseTokenCounts.get('GEN 1:2')).toBe(5);
    // heaven, earth, pass, away, words, pass, away
    expect(verseTokenCounts.get('MAT 24:35')).toBe(7);
    // fire, water
    expect(verseTokenCounts.get('PSA 66:12')).toBe(2);
    expect(verseTokenCounts.size).toBe(3);
  });

  it('counts every token when no stopword list is supplied', () => {
    const { verseTokenCounts } = buildConceptOccurrences(VERSES, LEXICON);
    expect(verseTokenCounts.get('PSA 66:12')).toBe(3); // fire, and, water
  });

  it('never lets a verse be more than fully covered', () => {
    const { occurrences, verseTokenCounts } = buildConceptOccurrences(VERSES, LEXICON, OPTS);
    const claimed = new Map<string, number>();
    for (const occurrence of occurrences) {
      claimed.set(occurrence.verseRef, (claimed.get(occurrence.verseRef) ?? 0) + occurrence.count);
    }
    for (const [ref, total] of claimed) {
      expect(total).toBeLessThanOrEqual(verseTokenCounts.get(ref)!);
    }
  });

  it('reports lexicon entries that matched nothing', () => {
    const { unusedConcepts } = buildConceptOccurrences(VERSES, LEXICON, OPTS);
    expect(unusedConcepts).toEqual(['covenant']);
  });

  it('reports verses with no content at all', () => {
    const { emptyVerses } = buildConceptOccurrences(
      [{ ref: 'GEN 1:1', text: 'the and of' }],
      LEXICON,
      OPTS,
    );
    expect(emptyVerses).toEqual(['GEN 1:1']);
  });

  it('accepts a Map lexicon as well as a plain object', () => {
    const asMap = new Map(Object.entries(LEXICON));
    expect(buildConceptOccurrences(VERSES, asMap, OPTS).occurrences).toEqual(
      buildConceptOccurrences(VERSES, LEXICON, OPTS).occurrences,
    );
  });

  it('folds case and diacritics when matching', () => {
    const { occurrences } = buildConceptOccurrences(
      [{ ref: 'GEN 1:1', text: 'WATER and Wáter' }],
      { water: ['water'] },
    );
    expect(occurrences).toEqual([{ conceptKey: 'water', verseRef: 'GEN 1:1', count: 2 }]);
  });

  it('claims each token for at most one concept, longest phrase first', () => {
    const { occurrences } = buildConceptOccurrences(
      [{ ref: 'MAT 24:35', text: 'Heaven and earth will pass away.' }],
      { to_pass_away: ['pass away'], to_depart: ['away'] },
      OPTS,
    );
    // "away" is consumed by the two-token phrase, so `to_depart` never fires.
    expect(occurrences).toEqual([
      { conceptKey: 'to_pass_away', verseRef: 'MAT 24:35', count: 2 },
    ]);
  });

  it('resolves a surface form claimed by two concepts deterministically', () => {
    const first = buildConceptOccurrences(
      [{ ref: 'GEN 1:2', text: 'water' }],
      { zeta_concept: ['water'], alpha_concept: ['water'] },
    );
    const second = buildConceptOccurrences(
      [{ ref: 'GEN 1:2', text: 'water' }],
      { alpha_concept: ['water'], zeta_concept: ['water'] },
    );
    expect(first.occurrences[0]!.conceptKey).toBe('alpha_concept');
    expect(second.occurrences).toEqual(first.occurrences);
  });

  it('gives a phrase made only of function words a count of zero', () => {
    const { occurrences, unusedConcepts } = buildConceptOccurrences(
      [{ ref: 'GEN 1:1', text: 'in the beginning' }],
      { the_definite: ['the'] },
      OPTS,
    );
    expect(occurrences).toEqual([]);
    expect(unusedConcepts).toEqual(['the_definite']);
  });

  it('ignores bare numerals unless asked to count them', () => {
    const verse = [{ ref: 'GEN 5:5', text: 'He lived 930 years.' }];
    expect(buildConceptOccurrences(verse, {}).verseTokenCounts.get('GEN 5:5')).toBe(3);
    expect(
      buildConceptOccurrences(verse, {}, { countNumerals: true }).verseTokenCounts.get('GEN 5:5'),
    ).toBe(4);
  });
});

describe('summaries', () => {
  it('totals tokens per concept for Concept.corpusFrequency', () => {
    const { occurrences } = buildConceptOccurrences(VERSES, LEXICON, OPTS);
    const totals = summarizeConceptFrequency(occurrences);
    expect(totals.get('water')).toBe(2);
    expect(totals.get('to_pass_away')).toBe(4);
    expect(totals.get('fire')).toBe(1);
    expect(totals.has('covenant')).toBe(false);
  });

  it('counts distinct verses per concept, not raw tokens', () => {
    const { occurrences } = buildConceptOccurrences(VERSES, LEXICON, OPTS);
    const verses = conceptVerseCounts(occurrences);
    expect(verses.get('water')).toBe(2);
    // Four tokens, but all in one verse.
    expect(verses.get('to_pass_away')).toBe(1);
  });
});

describe('corpus integration', () => {
  /**
   * The frequency counts are only meaningful if the references attached to
   * them are right, so the alignment invariant is exercised end to end: a
   * translation with a gap must still produce correctly-referenced counts.
   */
  it('counts against references recovered from a gappy translation', () => {
    const vrefs = parseVref(['GEN 1:2', 'GEN 1:3', 'PSA 66:12'].join('\n'));
    const text = ['The Spirit of God was hovering over the waters.', '', 'Fire and water.'].join('\n');

    const verses = parseAlignedText(vrefs, text);
    const { occurrences, verseTokenCounts } = buildConceptOccurrences(verses, LEXICON, OPTS);

    expect(verses.map((v) => v.ref)).toEqual(['GEN 1:2', 'PSA 66:12']);
    expect(verseTokenCounts.has('GEN 1:3')).toBe(false);
    expect(occurrences).toEqual([
      { conceptKey: 'fire', verseRef: 'PSA 66:12', count: 1 },
      { conceptKey: 'water', verseRef: 'GEN 1:2', count: 1 },
      { conceptKey: 'water', verseRef: 'PSA 66:12', count: 1 },
    ]);
  });
});
