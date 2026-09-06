import { describe, expect, it } from 'vitest';
import type { LanguageRecord, WordlistItem } from '@koine/types';
import { compareWordlists, formSimilarity, toSoundClasses } from './lexical.js';
import { haversineKm, rankDonors, scoreDonor, treeProximity } from './rank.js';
import { planElicitation } from './elicitation.js';

const AUSTRONESIAN = ['Austronesian', 'Malayo-Polynesian', 'Malayo-Chamic', 'Malayic'];

function lang(partial: Partial<LanguageRecord> & { iso: string; name: string }): LanguageRecord {
  return {
    id: partial.iso,
    iso: partial.iso,
    name: partial.name,
    family: partial.family ?? 'Austronesian',
    ancestry: partial.ancestry ?? AUSTRONESIAN,
    script: partial.script ?? 'Latn',
    latitude: partial.latitude ?? -2,
    longitude: partial.longitude ?? 102,
    scriptureStatus: partial.scriptureStatus ?? 'FULL_BIBLE',
    scriptureSource: partial.scriptureSource ?? null,
  };
}

function wordlist(entries: Record<string, string>): WordlistItem[] {
  return Object.entries(entries).map(([conceptKey, form]) => ({ conceptKey, form, ipa: null }));
}

describe('toSoundClasses', () => {
  it('maps related consonants to the same class', () => {
    expect(toSoundClasses('p')).toBe(toSoundClasses('b'));
    expect(toSoundClasses('t')).toBe(toSoundClasses('d'));
  });

  it('treats digraphs as single segments', () => {
    expect(toSoundClasses('ng')).toHaveLength(1);
    expect(toSoundClasses('ch')).toHaveLength(1);
  });

  it('ignores diacritics and case', () => {
    expect(toSoundClasses('Água')).toBe(toSoundClasses('agua'));
  });
});

describe('formSimilarity', () => {
  it('rates a plausible sound correspondence above an unrelated pair', () => {
    // air / aia is a real Malay-Minangkabau correspondence.
    const related = formSimilarity('air', 'aia');
    const unrelated = formSimilarity('air', 'maji');
    expect(related).toBeGreaterThan(unrelated);
  });

  it('scores identical forms at 1', () => {
    expect(formSimilarity('air', 'air')).toBe(1);
  });

  it('rates a voicing difference above a place-of-articulation difference', () => {
    expect(formSimilarity('pata', 'bata')).toBeGreaterThan(formSimilarity('pata', 'kata'));
  });
});

describe('compareWordlists', () => {
  it('only compares concepts both languages have', () => {
    const a = new Map([['water', ['air']], ['fire', ['api']]]);
    const b = new Map([['water', ['aia']]]);
    expect(compareWordlists(a, b).sharedConcepts).toBe(1);
  });

  it('takes the best-matching form when a concept has synonyms', () => {
    const a = new Map([['water', ['banyu', 'air']]]);
    const b = new Map([['water', ['air']]]);
    expect(compareWordlists(a, b).meanSimilarity).toBe(1);
  });

  it('returns zeroes rather than NaN when nothing overlaps', () => {
    const result = compareWordlists(new Map([['water', ['air']]]), new Map([['fire', ['api']]]));
    expect(result).toEqual({ meanSimilarity: 0, cognateRate: 0, sharedConcepts: 0 });
  });
});

describe('treeProximity', () => {
  it('is 1 for identical classification paths', () => {
    expect(treeProximity(AUSTRONESIAN, AUSTRONESIAN)).toBe(1);
  });

  it('falls as the shared prefix shortens', () => {
    const sibling = treeProximity(AUSTRONESIAN, [...AUSTRONESIAN.slice(0, 3), 'Chamic']);
    const distant = treeProximity(AUSTRONESIAN, ['Atlantic-Congo', 'Benue-Congo']);
    expect(sibling).toBeGreaterThan(distant);
    expect(distant).toBe(0);
  });
});

describe('haversineKm', () => {
  it('matches a known distance', () => {
    // London to Paris, about 344 km.
    expect(haversineKm(51.5074, -0.1278, 48.8566, 2.3522)).toBeGreaterThan(330);
    expect(haversineKm(51.5074, -0.1278, 48.8566, 2.3522)).toBeLessThan(360);
  });
});

describe('scoreDonor', () => {
  const target = lang({ iso: 'kvr', name: 'Kerinci', scriptureStatus: 'NONE' });

  it('scores a donor with no scripture at zero, however closely related', () => {
    const scored = scoreDonor({
      target,
      donor: lang({ iso: 'xxx', name: 'Sibling', scriptureStatus: 'NONE' }),
      targetWordlist: wordlist({ water: 'aia' }),
      donorWordlist: wordlist({ water: 'aia' }),
    });
    expect(scored.score).toBe(0);
    expect(scored.rationale).toContain('no scripture');
  });

  it('ranks a close relative above an unrelated language', () => {
    const close = scoreDonor({
      target,
      donor: lang({ iso: 'zsm', name: 'Malay' }),
      targetWordlist: wordlist({ water: 'aia', fire: 'api', eye: 'mato' }),
      donorWordlist: wordlist({ water: 'air', fire: 'api', eye: 'mata' }),
    });
    const far = scoreDonor({
      target,
      donor: lang({
        iso: 'swh',
        name: 'Swahili',
        family: 'Atlantic-Congo',
        ancestry: ['Atlantic-Congo', 'Benue-Congo', 'Bantoid'],
        latitude: -6,
        longitude: 39,
      }),
      targetWordlist: wordlist({ water: 'aia', fire: 'api', eye: 'mato' }),
      donorWordlist: wordlist({ water: 'maji', fire: 'moto', eye: 'jicho' }),
    });

    expect(close.score).toBeGreaterThan(far.score);
  });

  it('discounts lexical evidence when the wordlist is thin', () => {
    const shared = { target, donor: lang({ iso: 'zsm', name: 'Malay' }) };
    const thin = scoreDonor({
      ...shared,
      targetWordlist: wordlist({ water: 'aia' }),
      donorWordlist: wordlist({ water: 'air' }),
    });
    const thick = scoreDonor({
      ...shared,
      targetWordlist: wordlist(
        Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`c${i}`, 'mata'])),
      ),
      donorWordlist: wordlist(
        Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`c${i}`, 'mata'])),
      ),
    });

    expect(thick.evidenceCount).toBe(30);
    expect(thin.evidenceCount).toBe(1);
    expect(thick.score).toBeGreaterThan(thin.score);
  });

  it('reports the reasoning, not just the number', () => {
    const scored = scoreDonor({
      target,
      donor: lang({ iso: 'zsm', name: 'Malay' }),
      targetWordlist: wordlist({ water: 'aia' }),
      donorWordlist: wordlist({ water: 'air' }),
    });
    expect(scored.rationale).toContain('Malay');
    expect(scored.rationale).toContain('full Bible available');
  });
});

describe('rankDonors', () => {
  it('orders candidates and excludes the target itself', () => {
    const target = lang({ iso: 'kvr', name: 'Kerinci', scriptureStatus: 'NONE' });
    const ranked = rankDonors({
      target,
      targetWordlist: wordlist({ water: 'aia', fire: 'api', eye: 'mato' }),
      candidates: [
        { language: target, wordlist: [] },
        {
          language: lang({ iso: 'zsm', name: 'Malay' }),
          wordlist: wordlist({ water: 'air', fire: 'api', eye: 'mata' }),
        },
        {
          language: lang({
            iso: 'amh',
            name: 'Amharic',
            family: 'Afro-Asiatic',
            ancestry: ['Afro-Asiatic', 'Semitic'],
            script: 'Ethi',
            latitude: 9,
            longitude: 38,
          }),
          wordlist: wordlist({ water: 'wuha', fire: 'esat', eye: 'ayn' }),
        },
      ],
    });

    expect(ranked.map((r) => r.donorIso)).toEqual(['zsm', 'amh']);
    expect(ranked[0]!.score).toBeGreaterThan(ranked[1]!.score);
  });

  it('honours limit and minScore', () => {
    const target = lang({ iso: 'kvr', name: 'Kerinci', scriptureStatus: 'NONE' });
    const candidates = ['a', 'b', 'c'].map((iso) => ({
      language: lang({ iso, name: iso.toUpperCase() }),
      wordlist: wordlist({ water: 'air' }),
    }));

    expect(rankDonors({ target, targetWordlist: wordlist({ water: 'aia' }), candidates, limit: 2 })).toHaveLength(2);
    expect(
      rankDonors({ target, targetWordlist: wordlist({ water: 'aia' }), candidates, minScore: 0.99 }),
    ).toHaveLength(0);
  });
});

describe('evidence cap', () => {
  const target = lang({ iso: 'kvr', name: 'Kerinci', scriptureStatus: 'NONE' });

  // A donor that is identical on every non-lexical signal: same subgroup, same
  // script, same coordinates, full Bible. Only the wordlist depth varies.
  const perfectDonor = lang({ iso: 'zsm', name: 'Malay' });

  function scoreWithConcepts(n: number): number {
    const forms = Object.fromEntries(Array.from({ length: n }, (_, i) => [`c${i}`, 'mata']));
    return scoreDonor({
      target,
      donor: perfectDonor,
      targetWordlist: wordlist(forms),
      donorWordlist: wordlist(forms),
    }).score;
  }

  it('refuses to claim near-certainty on a single wordlist entry', () => {
    expect(scoreWithConcepts(1)).toBeLessThanOrEqual(0.62);
  });

  it('raises the ceiling as evidence accumulates', () => {
    expect(scoreWithConcepts(10)).toBeGreaterThan(scoreWithConcepts(1));
    expect(scoreWithConcepts(20)).toBeGreaterThan(scoreWithConcepts(10));
  });

  it('lets a fully evidenced donor reach the top of the range', () => {
    expect(scoreWithConcepts(40)).toBeGreaterThan(0.9);
  });

  it('still ranks a well-evidenced relative above a thinly evidenced one', () => {
    const thin = { language: lang({ iso: 'aaa', name: 'Thin' }), wordlist: wordlist({ water: 'air' }) };
    const thick = {
      language: lang({ iso: 'bbb', name: 'Thick' }),
      wordlist: wordlist(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`c${i}`, 'mata']))),
    };
    const ranked = rankDonors({
      target,
      targetWordlist: wordlist({
        water: 'aia',
        ...Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`c${i}`, 'mata'])),
      }),
      candidates: [thin, thick],
    });
    expect(ranked[0]!.donorIso).toBe('bbb');
  });
});

describe('planElicitation', () => {
  const verseTokenCounts = new Map([
    ['GEN 1:1', 10],
    ['GEN 1:2', 10],
    ['GEN 1:3', 10],
  ]);

  const occurrences = [
    // "common" covers most of every verse.
    { conceptKey: 'common', verseRef: 'GEN 1:1', count: 8 },
    { conceptKey: 'common', verseRef: 'GEN 1:2', count: 8 },
    { conceptKey: 'common', verseRef: 'GEN 1:3', count: 8 },
    { conceptKey: 'rare', verseRef: 'GEN 1:1', count: 1 },
    { conceptKey: 'covenant', verseRef: 'GEN 1:3', count: 1 },
  ];

  const concepts = [
    { key: 'common', gloss: 'common word', domain: null, keyTerm: false },
    { key: 'rare', gloss: 'rare word', domain: null, keyTerm: false },
    { key: 'covenant', gloss: 'covenant', domain: 'ritual', keyTerm: true },
  ];

  it('puts key terms first even when they are rare', () => {
    const plan = planElicitation({ concepts, occurrences, verseTokenCounts, budget: 3 });
    expect(plan.items[0]!.conceptKey).toBe('covenant');
  });

  it('otherwise prefers the concept that makes the most verses readable', () => {
    const plan = planElicitation({
      concepts: concepts.filter((c) => !c.keyTerm),
      occurrences,
      verseTokenCounts,
      budget: 2,
    });
    expect(plan.items[0]!.conceptKey).toBe('common');
    expect(plan.items[0]!.newlyReadableVerses).toBe(3);
  });

  it('reports monotonically increasing cumulative coverage', () => {
    const plan = planElicitation({ concepts, occurrences, verseTokenCounts, budget: 3 });
    const coverages = plan.items.map((i) => i.cumulativeCoverage);
    for (let i = 1; i < coverages.length; i++) {
      expect(coverages[i]!).toBeGreaterThanOrEqual(coverages[i - 1]!);
    }
    expect(coverages.at(-1)).toBeCloseTo(26 / 30, 3);
  });

  it('excludes concepts the team already collected but still counts their coverage', () => {
    const plan = planElicitation({
      concepts,
      occurrences,
      verseTokenCounts,
      budget: 3,
      known: ['common'],
    });
    expect(plan.items.map((i) => i.conceptKey)).not.toContain('common');
    expect(plan.tokenCoverage).toBeGreaterThan(0.7);
  });

  it('respects the budget', () => {
    expect(planElicitation({ concepts, occurrences, verseTokenCounts, budget: 1 }).items).toHaveLength(1);
  });
});
