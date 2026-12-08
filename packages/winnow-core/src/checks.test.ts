import { describe, expect, it } from 'vitest';
import type { CheckContext, VerseRecord } from '@koine/types';
import {
  encodingCheck,
  parallelPassageCheck,
  rejectedTermCheck,
  revisionSwapCheck,
  structuralCheck,
  termConsistencyCheck,
  untranslatedCheck,
} from './checks.js';
import { combineEvidence, prioritize, rollupByVerse, runChecks } from './index.js';

let counter = 0;
function verse(partial: Partial<VerseRecord> & { source: string }): VerseRecord {
  counter += 1;
  return {
    id: partial.id ?? `v${counter}`,
    ref: partial.ref ?? `GEN 1:${counter}`,
    book: partial.book ?? 'GEN',
    chapter: partial.chapter ?? 1,
    verse: partial.verse ?? counter,
    ordinal: partial.ordinal ?? counter,
    source: partial.source,
    draft: partial.draft ?? null,
    backTrans: partial.backTrans ?? null,
    revision: partial.revision ?? null,
  };
}

function ctx(verses: VerseRecord[], terms: CheckContext['terms'] = []): CheckContext {
  return { verses, terms };
}

describe('termConsistencyCheck', () => {
  it('flags a verse whose draft is missing every approved rendering', () => {
    const verses = [
      verse({ source: 'the covenant of the Lord', draft: 'perjanjian Tuhan' }),
      verse({ source: 'he remembered his covenant', draft: 'dia ingat perjanjian dia' }),
      verse({ source: 'a covenant forever', draft: 'suatu janji selamanya' }),
    ];
    const findings = termConsistencyCheck.run(
      ctx(verses, [{ sourceLemma: 'covenant', gloss: null, approved: ['perjanjian'], rejected: [] }]),
    );

    expect(findings).toHaveLength(1);
    expect(findings[0]!.ref).toBe(verses[2]!.ref);
    expect(findings[0]!.evidence['consistency']).toBeCloseTo(2 / 3, 3); // evidence is rounded to 3dp
  });

  it('scores a miss higher when the term is otherwise rendered consistently', () => {
    const consistent = Array.from({ length: 9 }, () =>
      verse({ source: 'the covenant', draft: 'perjanjian itu' }),
    );
    consistent.push(verse({ source: 'the covenant', draft: 'sesuatu yang lain' }));

    const inconsistent = Array.from({ length: 5 }, () =>
      verse({ source: 'the covenant', draft: 'perjanjian itu' }),
    );
    inconsistent.push(...Array.from({ length: 5 }, () => verse({ source: 'the covenant', draft: 'lain' })));

    const term = { sourceLemma: 'covenant', gloss: null, approved: ['perjanjian'], rejected: [] };
    const strong = termConsistencyCheck.run(ctx(consistent, [term]));
    const weak = termConsistencyCheck.run(ctx(inconsistent, [term]));

    expect(strong[0]!.score).toBeGreaterThan(weak[0]!.score);
  });

  it('groups every miss of one term into a single finding anchored on the first', () => {
    const verses = [
      verse({ source: 'the covenant', draft: 'perjanjian itu' }),
      verse({ source: 'the covenant', draft: 'perjanjian itu' }),
      verse({ source: 'the covenant', draft: 'perjanjian itu' }),
      verse({ source: 'his covenant', draft: 'janji dia' }),
      verse({ source: 'a covenant', draft: 'suatu ikatan' }),
    ];
    const findings = termConsistencyCheck.run(
      ctx(verses, [
        { sourceLemma: 'covenant', gloss: null, approved: ['perjanjian'], rejected: [] },
      ]),
    );

    expect(findings).toHaveLength(1);
    expect(findings[0]!.ref).toBe(verses[3]!.ref);
    expect(findings[0]!.evidence['missCount']).toBe(2);
    expect(findings[0]!.evidence['verses']).toEqual([
      { verseId: verses[3]!.id, ref: verses[3]!.ref },
      { verseId: verses[4]!.id, ref: verses[4]!.ref },
    ]);
    expect(findings[0]!.message).toContain('2 of 5 verses');
  });

  it('stays silent when the term has no approved renderings to check against', () => {
    const verses = [verse({ source: 'the covenant', draft: 'apa pun' })];
    const findings = termConsistencyCheck.run(
      ctx(verses, [{ sourceLemma: 'covenant', gloss: null, approved: [], rejected: [] }]),
    );
    expect(findings).toEqual([]);
  });
});

describe('rejectedTermCheck', () => {
  it('flags an explicitly rejected rendering at high severity', () => {
    const verses = [verse({ source: 'the covenant', draft: 'kontrak itu' })];
    const findings = rejectedTermCheck.run(
      ctx(verses, [
        { sourceLemma: 'covenant', gloss: null, approved: ['perjanjian'], rejected: ['kontrak'] },
      ]),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]!.severity).toBe('HIGH');
    expect(findings[0]!.score).toBeGreaterThan(0.9);
  });
});

describe('structuralCheck', () => {
  const baseline = (): VerseRecord[] =>
    Array.from({ length: 20 }, () =>
      verse({
        source: 'one two three four five six seven eight',
        draft: 'satu dua tiga empat lima enam tujuh delapan',
      }),
    );

  it('needs a baseline before it will say anything', () => {
    const tooFew = Array.from({ length: 5 }, () =>
      verse({ source: 'one two three', draft: 'satu dua tiga' }),
    );
    expect(structuralCheck.run(ctx(tooFew))).toEqual([]);
  });

  it('flags a draft far shorter than the project ratio as an omission', () => {
    const verses = baseline();
    const short = verse({ source: 'one two three four five six seven eight', draft: 'satu' });
    verses.push(short);

    const findings = structuralCheck.run(ctx(verses));
    const omission = findings.find((f) => f.ref === short.ref);

    expect(omission).toBeDefined();
    expect(omission!.checkType).toBe('STRUCTURAL_OMISSION');
  });

  it('flags a draft far longer than the project ratio as an addition', () => {
    const verses = baseline();
    const long = verse({
      source: 'one two',
      draft: 'satu dua tiga empat lima enam tujuh delapan sembilan sepuluh sebelas dua belas',
    });
    verses.push(long);

    const findings = structuralCheck.run(ctx(verses));
    const addition = findings.find((f) => f.ref === long.ref);

    expect(addition).toBeDefined();
    expect(addition!.checkType).toBe('STRUCTURAL_ADDITION');
  });

  it('does not flag a corpus whose ratios are merely varied', () => {
    const verses = Array.from({ length: 30 }, (_, i) =>
      verse({
        source: 'one two three four five six',
        draft: Array.from({ length: 5 + (i % 3) }, (_, j) => `w${j}`).join(' '),
      }),
    );
    expect(structuralCheck.run(ctx(verses))).toEqual([]);
  });
});

describe('untranslatedCheck', () => {
  it('flags a draft identical to the source', () => {
    const text = 'In the beginning God created the heavens and the earth.';
    const findings = untranslatedCheck.run(ctx([verse({ source: text, draft: text })]));
    expect(findings).toHaveLength(1);
    expect(findings[0]!.evidence['identical']).toBe(true);
  });

  it('ignores an undrafted verse rather than treating absence as a defect', () => {
    expect(untranslatedCheck.run(ctx([verse({ source: 'anything', draft: null })]))).toEqual([]);
  });

  it('ignores a genealogy whose tokens are all proper nouns', () => {
    // Identical is correct here: every token is a transliterated name, so the
    // Tagalog and the English really are the same string.
    const text = 'Serug, Nahor, Terah,';
    expect(untranslatedCheck.run(ctx([verse({ source: text, draft: text })]))).toEqual([]);
    expect(
      untranslatedCheck.run(ctx([verse({ source: 'Ebal, Abimael, Sheba,', draft: 'Ebal, Abimael, Sheba,' })])),
    ).toEqual([]);
  });

  it('still flags a real sentence left untranslated, capitals and all', () => {
    const text = 'Paul, a servant of Jesus Christ, called to be an apostle of God.';
    expect(untranslatedCheck.run(ctx([verse({ source: text, draft: text })]))).toHaveLength(1);
  });

  it('ignores a genuine translation', () => {
    const findings = untranslatedCheck.run(
      ctx([verse({ source: 'the light shone in the darkness', draft: 'cahaya bersinar di kegelapan' })]),
    );
    expect(findings).toEqual([]);
  });
});

describe('encodingCheck', () => {
  it('flags a replacement character above a mixed-script warning', () => {
    const mojibake = untranslatedCheck && encodingCheck.run(ctx([verse({ source: 'x', draft: 'perjanjian� itu' })]));
    expect(mojibake).toHaveLength(1);
    expect(mojibake[0]!.score).toBeGreaterThan(0.8);
  });

  it('is quiet on clean text', () => {
    expect(encodingCheck.run(ctx([verse({ source: 'x', draft: 'perjanjian itu' })]))).toEqual([]);
  });
});

describe('parallelPassageCheck', () => {
  // MAT 24:35 and MRK 13:31 are a registered synoptic pair.
  const sourceText = 'Heaven and earth will pass away but my words will never pass away';

  it('flags divergent drafts of a repeated source passage', () => {
    const verses = [
      verse({ ref: 'MAT 24:35', book: 'MAT', source: sourceText, draft: 'langit dan bumi akan lenyap tetapi firmanku tidak akan lenyap' }),
      verse({ ref: 'MRK 13:31', book: 'MRK', source: sourceText, draft: 'dunia ini hilang namun ucapan saya kekal selamanya' }),
    ];
    const findings = parallelPassageCheck.run(ctx(verses));

    expect(findings).toHaveLength(1);
    expect(findings[0]!.evidence['pairedRef']).toBe('MRK 13:31');
  });

  it('stays quiet when both drafts render the repetition the same way', () => {
    const draft = 'langit dan bumi akan lenyap tetapi firmanku tidak akan lenyap';
    const verses = [
      verse({ ref: 'MAT 24:35', book: 'MAT', source: sourceText, draft }),
      verse({ ref: 'MRK 13:31', book: 'MRK', source: sourceText, draft }),
    ];
    expect(parallelPassageCheck.run(ctx(verses))).toEqual([]);
  });

  it('catches a reordering, which set overlap alone cannot see', () => {
    // Same tokens, same counts, opposite order. A set-based comparison scores
    // this as identical; a reviewer would not.
    const draft = 'langit dan bumi akan lenyap tetapi firmanku tidak akan lenyap';
    const reversed = draft.split(' ').reverse().join(' ');
    const verses = [
      verse({ ref: 'MAT 24:35', book: 'MAT', source: sourceText, draft }),
      verse({ ref: 'MRK 13:31', book: 'MRK', source: sourceText, draft: reversed }),
    ];
    expect(parallelPassageCheck.run(ctx(verses))).toHaveLength(1);
  });

  it('reports each pair once, not once per direction', () => {
    const verses = [
      verse({ ref: 'MAT 24:35', book: 'MAT', source: sourceText, draft: 'aaa bbb ccc ddd' }),
      verse({ ref: 'MRK 13:31', book: 'MRK', source: sourceText, draft: 'zzz yyy xxx www' }),
    ];
    expect(parallelPassageCheck.run(ctx(verses))).toHaveLength(1);
  });
});

describe('combineEvidence', () => {
  it('treats two weak signals as stronger than either alone', () => {
    expect(combineEvidence([0.5, 0.5])).toBeCloseTo(0.75, 5);
  });

  it('is bounded at 1 and 0', () => {
    expect(combineEvidence([])).toBe(0);
    expect(combineEvidence([1, 0.4])).toBe(1);
  });
});

describe('prioritize', () => {
  it('lifts a verse that several checks agree on', () => {
    const corroborated = verse({ source: 'x', draft: 'y' });
    const lone = verse({ source: 'x', draft: 'y' });

    const ranked = prioritize([
      {
        verseId: lone.id,
        ref: lone.ref,
        checkType: 'STRUCTURAL_OMISSION',
        severity: 'MEDIUM',
        score: 0.6,
        message: 'lone',
        evidence: {},
      },
      {
        verseId: corroborated.id,
        ref: corroborated.ref,
        checkType: 'TERM_INCONSISTENCY',
        severity: 'MEDIUM',
        score: 0.6,
        message: 'a',
        evidence: {},
      },
      {
        verseId: corroborated.id,
        ref: corroborated.ref,
        checkType: 'ENCODING',
        severity: 'MEDIUM',
        score: 0.55,
        message: 'b',
        evidence: {},
      },
    ]);

    const loneRanked = ranked.find((f) => f.message === 'lone')!;
    const corroboratedRanked = ranked.find((f) => f.message === 'a')!;

    expect(corroboratedRanked.priority).toBeGreaterThan(loneRanked.priority);
    expect(ranked[0]!.message).toBe('a');
  });

  it('returns findings sorted by priority descending', () => {
    const ranked = prioritize([
      { verseId: 'a', ref: 'GEN 1:1', checkType: 'ENCODING', severity: 'LOW', score: 0.2, message: 'low', evidence: {} },
      { verseId: 'b', ref: 'GEN 1:2', checkType: 'UNTRANSLATED', severity: 'HIGH', score: 0.95, message: 'high', evidence: {} },
    ]);
    expect(ranked.map((f) => f.message)).toEqual(['high', 'low']);
  });
});

describe('runChecks', () => {
  it('runs only the enabled checks and reports the rest as skipped', () => {
    const result = runChecks(ctx([verse({ source: 'x', draft: 'x' })]), { enabled: ['UNTRANSLATED'] });
    const ran = result.summary.filter((s) => !s.skipped);
    expect(ran.map((s) => s.type)).toEqual(['UNTRANSLATED']);
    expect(result.findings).toHaveLength(1);
  });

  it('records a throwing check instead of failing the whole run', () => {
    const exploding = {
      type: 'ENCODING' as const,
      label: 'Exploding',
      requiresMl: false,
      run(): never {
        throw new Error('boom');
      },
    };
    const result = runChecks(ctx([verse({ source: 'x', draft: 'x' })]), {
      checks: [exploding, untranslatedCheck],
    });

    expect(result.summary.find((s) => s.label === 'Exploding')?.error).toBe('boom');
    expect(result.findings).toHaveLength(1);
  });

  it('produces nothing for a clean, consistent corpus', () => {
    const verses = Array.from({ length: 30 }, (_, i) =>
      verse({ source: `word${i} word${i} word${i}`, draft: `kata${i} kata${i} kata${i}` }),
    );
    const result = runChecks(ctx(verses));
    expect(result.findings).toEqual([]);
  });
});

describe('rollupByVerse', () => {
  it('collapses several findings on one verse into a single row', () => {
    const ranked = prioritize([
      { verseId: 'v1', ref: 'GEN 1:1', checkType: 'ENCODING', severity: 'LOW', score: 0.5, message: 'a', evidence: {} },
      { verseId: 'v1', ref: 'GEN 1:1', checkType: 'UNTRANSLATED', severity: 'HIGH', score: 0.9, message: 'b', evidence: {} },
      { verseId: 'v2', ref: 'GEN 1:2', checkType: 'ENCODING', severity: 'LOW', score: 0.4, message: 'c', evidence: {} },
    ]);
    const rollups = rollupByVerse(ranked);

    expect(rollups).toHaveLength(2);
    expect(rollups[0]!.verseId).toBe('v1');
    expect(rollups[0]!.checkTypes).toHaveLength(2);
    expect(rollups[0]!.confidence).toBeCloseTo(0.95, 5);
  });
});

describe('revisionSwapCheck', () => {
  const revised = (n: number) =>
    verse({ source: 'the people went', draft: `orang lama pergi ${n}`, revision: `orang baru pergi ${n}` });

  it('flags unrevised verses that keep a word the revised verses replaced, as one finding', () => {
    const pending = [
      verse({ source: 'the people came', draft: 'orang lama datang' }),
      verse({ source: 'the people sat', draft: 'orang lama duduk' }),
    ];
    const findings = revisionSwapCheck.run(
      ctx([...[1, 2, 3, 4, 5].map(revised), ...pending, verse({ source: 'x', draft: 'orang baru' })]),
    );

    expect(findings).toHaveLength(1);
    expect(findings[0]!.ref).toBe(pending[0]!.ref);
    expect(findings[0]!.score).toBeCloseTo(0.9, 5);
    expect(findings[0]!.evidence).toMatchObject({ from: 'lama', to: 'baru', pendingCount: 2 });
  });

  it('returns nothing when no verse has been revised', () => {
    expect(revisionSwapCheck.run(ctx([verse({ source: 'x', draft: 'orang lama' })]))).toEqual([]);
  });
});
