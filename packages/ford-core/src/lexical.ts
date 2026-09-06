/**
 * Phonologically-aware lexical comparison.
 *
 * Plain edit distance treats "p" versus "b" as no closer than "p" versus "k",
 * which is wrong for judging language relatedness: the first is a routine
 * correspondence between related languages, the second is not. This module
 * maps characters to sound classes and charges a reduced substitution cost
 * within a class, following the sound-class approach used in computational
 * historical linguistics.
 *
 * The output feeds the lexical component of a donor score, and the cognate
 * rate it produces is the same quantity a lexicostatistic wordlist comparison
 * reports, so a linguist can sanity-check it against their own numbers.
 */

/** Broad articulatory classes. Deliberately coarse; orthographies are noisy. */
const SOUND_CLASSES: Array<{ cls: string; chars: string }> = [
  { cls: 'P', chars: 'pbfvʙɸβ' }, // labial
  { cls: 'T', chars: 'tdθðszʃʒ' }, // dental and alveolar
  { cls: 'K', chars: 'kgqxɣχʁ' }, // velar and uvular
  { cls: 'N', chars: 'mnŋɲɳ' }, // nasal
  { cls: 'R', chars: 'rlɾɭʎɽ' }, // liquid
  { cls: 'J', chars: 'jwɥ' }, // glide
  { cls: 'H', chars: 'hʔɦ' }, // laryngeal
  { cls: 'C', chars: 'ʧʤ' }, // affricate
  { cls: 'V', chars: 'aeiouɑɛɪɔʊəæœøyɨʉ' }, // vowel
];

const CLASS_OF = new Map<string, string>();
for (const { cls, chars } of SOUND_CLASSES) {
  for (const ch of chars) CLASS_OF.set(ch, cls);
}

/** Digraphs that behave as a single segment in many orthographies. */
const DIGRAPHS: Record<string, string> = {
  ch: 'C',
  sh: 'T',
  th: 'T',
  ph: 'P',
  kh: 'K',
  gh: 'K',
  ng: 'N',
  ny: 'N',
  dz: 'C',
  ts: 'C',
  zh: 'T',
};

/** Classes that commonly correspond across related languages. */
const RELATED_CLASSES: Array<[string, string]> = [
  ['P', 'J'],
  ['T', 'C'],
  ['K', 'H'],
  ['N', 'R'],
];
const RELATED = new Set(RELATED_CLASSES.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));

function stripDiacritics(input: string): string {
  return input.normalize('NFD').replace(/\p{M}+/gu, '');
}

/**
 * Convert an orthographic or IPA form into a sound-class string.
 * Unknown characters become "?" and never match anything but themselves.
 */
export function toSoundClasses(form: string): string {
  const text = stripDiacritics(form.toLowerCase()).replace(/[^\p{L}ʔʧʤ]/gu, '');
  const out: string[] = [];

  for (let i = 0; i < text.length; ) {
    const two = text.slice(i, i + 2);
    const digraph = DIGRAPHS[two];
    if (digraph) {
      out.push(digraph);
      i += 2;
      continue;
    }
    const ch = text[i]!;
    out.push(CLASS_OF.get(ch) ?? '?');
    i += 1;
  }

  return out.join('');
}

function substitutionCost(a: string, b: string): number {
  if (a === b) return 0;
  if (a === '?' || b === '?') return 1;
  return RELATED.has(`${a}|${b}`) ? 0.5 : 1;
}

/** Weighted edit distance over sound classes. */
export function soundClassDistance(a: string, b: string): number {
  const x = toSoundClasses(a);
  const y = toSoundClasses(b);
  if (x === y) return 0;
  if (x.length === 0) return y.length;
  if (y.length === 0) return x.length;

  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  let curr = new Array<number>(y.length + 1);

  for (let i = 1; i <= x.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= y.length; j++) {
      curr[j] = Math.min(
        curr[j - 1]! + 1,
        prev[j]! + 1,
        prev[j - 1]! + substitutionCost(x[i - 1]!, y[j - 1]!),
      );
    }
    [prev, curr] = [curr, prev];
  }

  return prev[y.length]!;
}

/** 1 for phonologically identical, 0 for unrelated. Length-normalized. */
export function formSimilarity(a: string, b: string): number {
  const x = toSoundClasses(a);
  const y = toSoundClasses(b);
  const longest = Math.max(x.length, y.length);
  if (longest === 0) return 0;
  return Math.max(0, 1 - soundClassDistance(a, b) / longest);
}

/** Above this, a pair of forms is counted as a likely cognate. */
export const COGNATE_THRESHOLD = 0.62;

export interface LexicalComparison {
  /** Mean similarity across concepts both languages have a form for. */
  meanSimilarity: number;
  /** Share of shared concepts whose best form pair looks cognate. */
  cognateRate: number;
  sharedConcepts: number;
}

/**
 * Compare two wordlists concept by concept.
 *
 * Where a language has several forms for a concept, the best-matching pair
 * wins, since synonymy should not be penalized as distance.
 */
export function compareWordlists(
  a: Map<string, string[]>,
  b: Map<string, string[]>,
): LexicalComparison {
  const similarities: number[] = [];
  let cognates = 0;

  for (const [concept, formsA] of a) {
    const formsB = b.get(concept);
    if (!formsB || formsB.length === 0 || formsA.length === 0) continue;

    let best = 0;
    for (const formA of formsA) {
      for (const formB of formsB) {
        const similarity = formSimilarity(formA, formB);
        if (similarity > best) best = similarity;
      }
    }

    similarities.push(best);
    if (best >= COGNATE_THRESHOLD) cognates++;
  }

  if (similarities.length === 0) {
    return { meanSimilarity: 0, cognateRate: 0, sharedConcepts: 0 };
  }

  const mean = similarities.reduce((sum, v) => sum + v, 0) / similarities.length;
  return {
    meanSimilarity: mean,
    cognateRate: cognates / similarities.length,
    sharedConcepts: similarities.length,
  };
}
