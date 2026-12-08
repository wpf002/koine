import { describe, expect, it } from 'vitest';
import { evVerseRefs } from './domain';

describe('evVerseRefs', () => {
  it('reads refs from grouped term evidence and skips malformed entries', () => {
    const evidence = {
      verses: [{ verseId: 'a', ref: 'MAT 1:1' }, { verseId: 'b' }, 'MAT 1:3', { ref: 'MAT 1:4' }],
    };
    expect(evVerseRefs(evidence, 'verses')).toEqual(['MAT 1:1', 'MAT 1:4']);
  });

  it('returns nothing when the key is absent or not a list', () => {
    expect(evVerseRefs({}, 'verses')).toEqual([]);
    expect(evVerseRefs({ verses: 'MAT 1:1' }, 'verses')).toEqual([]);
  });
});
