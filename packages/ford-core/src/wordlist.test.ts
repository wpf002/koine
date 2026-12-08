import { describe, expect, it } from 'vitest';
import { MAX_FORM_LENGTH, missingWordlistColumns, parseWordlist } from './wordlist.js';

const CONCEPTS = new Set(['water', 'fire', 'to_eat']);

describe('missingWordlistColumns', () => {
  it('accepts aliases in any case and names what is missing', () => {
    expect(missingWordlistColumns(['Concept', 'Form', 'IPA'])).toEqual([]);
    expect(missingWordlistColumns(['key', 'word'])).toEqual([]);
    expect(missingWordlistColumns(['concept', 'gloss'])).toEqual(['form']);
  });
});

describe('parseWordlist', () => {
  it('keeps valid rows, normalizes concept case and blank IPA', () => {
    const parsed = parseWordlist(
      [
        { concept: 'Water', form: ' aia ', ipa: '' },
        { concept: 'to_eat', form: 'makan', ipa: 'makan' },
      ],
      CONCEPTS,
    );
    expect(parsed.entries).toEqual([
      { conceptKey: 'water', form: 'aia', ipa: null },
      { conceptKey: 'to_eat', form: 'makan', ipa: 'makan' },
    ]);
    expect(parsed.rejected).toEqual([]);
  });

  it('rejects unknown concepts, empty and overlong forms with their row number', () => {
    const parsed = parseWordlist(
      [
        { concept: 'banana', form: 'pisang' },
        { concept: 'fire', form: '' },
        { concept: 'fire', form: 'x'.repeat(MAX_FORM_LENGTH + 1) },
        { concept: '', form: 'api' },
      ],
      CONCEPTS,
    );
    expect(parsed.entries).toEqual([]);
    expect(parsed.rejected.map((rejection) => rejection.row)).toEqual([1, 2, 3, 4]);
    expect(parsed.rejected[0]?.reason).toBe('Unknown concept "banana".');
  });

  it('collapses duplicate concept and form pairs but keeps synonyms', () => {
    const parsed = parseWordlist(
      [
        { concept: 'fire', form: 'api' },
        { concept: 'fire', form: 'api' },
        { concept: 'fire', form: 'geni' },
      ],
      CONCEPTS,
    );
    expect(parsed.entries.map((entry) => entry.form)).toEqual(['api', 'geni']);
    expect(parsed.duplicates).toBe(1);
  });
});
