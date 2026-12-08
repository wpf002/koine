import { describe, expect, it } from 'vitest';
import { deriveRevisionSwaps, revisionEdits } from './revision-swaps.js';

describe('revisionEdits', () => {
  it('reports a replaced word as one drop and one addition', () => {
    expect(revisionEdits('orang lama pergi', 'orang baru pergi')).toEqual({
      dropped: ['lama'],
      added: ['baru'],
    });
  });

  it('treats a respelling as no edit', () => {
    expect(revisionEdits('ezɨ gumazɨ ghua', 'ezɨ gumazi ghua')).toEqual({ dropped: [], added: [] });
  });

  it('treats two words written together as no edit, in either direction', () => {
    expect(revisionEdits('ovaviba 14 plan', 'ovaviba 14plan')).toEqual({ dropped: [], added: [] });
    expect(revisionEdits('ovaviba 14plan', 'ovaviba 14 plan')).toEqual({ dropped: [], added: [] });
  });
});

describe('deriveRevisionSwaps', () => {
  const swapped = (count: number) =>
    Array.from({ length: count }, (_, n) => ({
      earlier: `orang lama pergi ${n}`,
      later: `orang baru pergi ${n}`,
    }));
  const kept = (count: number) =>
    Array.from({ length: count }, (_, n) => ({
      earlier: `orang lama datang ${n}`,
      later: `orang lama datang ${n}`,
    }));

  it('learns a word replaced across revised verses, with the share that took it', () => {
    expect(deriveRevisionSwaps([...swapped(6), ...kept(2)])).toEqual([
      { from: 'lama', to: 'baru', revisedVerses: 6, occurrences: 8, rate: 0.75 },
    ]);
  });

  it('ignores a replacement made in too few verses to be a decision', () => {
    expect(deriveRevisionSwaps(swapped(4))).toEqual([]);
  });

  it('ignores a word kept in most of its verses', () => {
    expect(deriveRevisionSwaps([...swapped(5), ...kept(25)])).toEqual([]);
  });

  it('ignores a word dropped with no consistent replacement', () => {
    const scattered = Array.from({ length: 6 }, (_, n) => ({
      earlier: `orang lama pergi`,
      later: `orang pergi ${['satu', 'dua', 'tiga', 'empat', 'lima', 'enam'][n]}`,
    }));
    expect(deriveRevisionSwaps(scattered)).toEqual([]);
  });
});
