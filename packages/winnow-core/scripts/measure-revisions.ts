/**
 * Queue precision against a real revision, instead of against a consultant.
 *
 * A published translation that was later revised records, verse by verse,
 * where its own team decided the text needed work. Run Winnow on the earlier
 * edition and ask of each finding: did the revisers change that verse? That
 * is a human judgement made without Winnow in the room, which neither the
 * false-positive run nor the injected defects can give.
 *
 * The pair is Aruamu (msy, Papua New Guinea): the 2004 New Testament against
 * the 2020 Bible from the same publisher. A scan of every minority language
 * in the eBible corpus with two editions found no other pair that is a
 * revision rather than a different dialect, script, orthography or an import
 * artifact, so there is no held-out pair. Nothing here is tuned; it only
 * measures.
 *
 * What counts as revised. The 2020 edition also respelled the language (ɨ to
 * i in many words), so most verses differ somehow. A token change counts only
 * when it is not a respelling of a token on the other side or two tokens
 * written together (`14 plan` became `14plan`); a verse counts as
 * revised when at least REVISED_MIN_EDITS such tokens were added, dropped or
 * replaced. That threshold was fixed before the first run and not moved.
 *
 * The first run showed most "revised" verses came from project-wide
 * replacements: one word for "men" became a word for "men and women" in
 * about 550 verses, and `ikara` became `ghaze` in 153 of 169. Those are
 * term decisions made once for the whole book, which no verse-level check
 * predicts. So two definitions are reported. "Any revision" counts them;
 * "verse-specific" ignores a token change that recurs in SYSTEMIC_MIN_VERSES
 * or more verses. The second was added after seeing the first, which is
 * stated here because it is the kind of choice that can flatter a result.
 *
 * Those project-wide swaps are what the revision-swap check targets. It is
 * scored here by learning swaps from SWAP_TRAINING_BOOKS and asking, of each
 * held-out verse it flags, whether the revisers dropped the old word there.
 *
 * What it does not show. Revisers change verses for reasons Winnow cannot
 * see (exegesis, style) and leave some real defects alone, so precision here
 * is a floor on usefulness, not a ceiling. Winnow also flags long verses more
 * often, and long verses get revised more, so precision is compared with a
 * length-matched baseline, not only with the overall revision rate.
 *
 * Usage: pnpm --filter @koine/winnow-core measure:revisions
 */

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { alignTranslations, parseVref } from '@koine/corpus';
import { tokenize } from '@koine/usfm';
import type { CheckFinding, VerseRecord } from '@koine/types';
import {
  deriveRevisionSwaps,
  revisionEdits,
  revisionSwapCheck,
  revisionTokens,
  runChecks,
  type RevisionSwap,
} from '../src/index.js';
import { DATA_DIR, fetchCached, toVerses } from './harness.js';

const SOURCE = 'eng-engwebp';
const EARLIER = 'msy-msy';
const LATER = 'msy-msy2020';

/** About a phrase. Smaller counts catch punctuation-driven token splits. */
const REVISED_MIN_EDITS = 3;
/** A token added or dropped in this many verses is a project-wide decision. */
const SYSTEMIC_MIN_VERSES = 10;
const DEPTHS = [25, 50, 100];
/**
 * Swaps are learned from these books and scored on the rest of the New
 * Testament, so no verse they are judged on was seen while learning them.
 * The Gospels and Acts first is a common revision order; the split was fixed
 * before the first run.
 */
const SWAP_TRAINING_BOOKS = new Set(['MAT', 'MRK', 'LUK', 'JHN', 'ACT']);
const SWAP_QUEUE_DEPTHS = [5, 10, 20];
const SWAP_RATE_BANDS = [0.2, 0.4, 0.6, 0.8, 1.01];
const LENGTH_BANDS = 10;

function lengthBand(tokens: number, cuts: number[]): number {
  const band = cuts.findIndex((cut) => tokens <= cut);
  return band < 0 ? cuts.length : band;
}

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

/**
 * The revision rate among verses of the same length decile, so a check that
 * merely prefers long verses scores a lift of 1.
 */
function lengthMatchedRate(
  revised: ReadonlySet<string>,
  verses: ReadonlyArray<{ ref: string }>,
  tokensByRef: ReadonlyMap<string, number>,
): (ref: string) => number {
  const sortedLengths = [...tokensByRef.values()].sort((a, b) => a - b);
  const cuts = Array.from(
    { length: LENGTH_BANDS - 1 },
    (_, band) => sortedLengths[Math.floor(((band + 1) * sortedLengths.length) / LENGTH_BANDS)] ?? 0,
  );
  const bandTotals = new Array<number>(LENGTH_BANDS).fill(0);
  const bandRevised = new Array<number>(LENGTH_BANDS).fill(0);
  for (const verse of verses) {
    const band = lengthBand(tokensByRef.get(verse.ref) ?? 0, cuts);
    bandTotals[band]!++;
    if (revised.has(verse.ref)) bandRevised[band]!++;
  }
  return (ref: string) => {
    const band = lengthBand(tokensByRef.get(ref) ?? 0, cuts);
    return (bandRevised[band] ?? 0) / Math.max(bandTotals[band] ?? 0, 1);
  };
}

interface RankedFinding {
  ref: string;
  checkType: string;
}

function report(
  label: string,
  revised: ReadonlySet<string>,
  verses: ReadonlyArray<{ ref: string }>,
  tokensByRef: ReadonlyMap<string, number>,
  findings: readonly RankedFinding[],
): Array<Record<string, unknown>> {
  const expectedFor = lengthMatchedRate(revised, verses, tokensByRef);

  console.log(
    `\n=== ${label}: ${revised.size} of ${verses.length} verses (${pct(revised.size / verses.length)}) ===`,
  );
  console.log('depth  findings  on revised verse  precision  length-matched  lift');

  const rows: Array<Record<string, unknown>> = [];
  for (const depth of [...DEPTHS.filter((d) => d < findings.length), findings.length]) {
    const top = findings.slice(0, depth);
    const hits = top.filter((finding) => revised.has(finding.ref)).length;
    const expected = top.reduce((sum, finding) => sum + expectedFor(finding.ref), 0) / top.length;
    const precision = hits / top.length;
    console.log(
      `${String(depth).padStart(5)}  ${String(top.length).padStart(8)}  ${String(hits).padStart(16)}  ` +
        `${pct(precision).padStart(9)}  ${pct(expected).padStart(14)}  ${(precision / expected).toFixed(2)}x`,
    );
    rows.push({ depth, findings: top.length, hits, precision, lengthMatched: expected });
  }

  console.log('\ncheck type                    findings  precision  length-matched');
  const byType = new Map<string, string[]>();
  for (const finding of findings) {
    byType.set(finding.checkType, [...(byType.get(finding.checkType) ?? []), finding.ref]);
  }
  for (const [checkType, refs] of [...byType].sort((a, b) => b[1].length - a[1].length)) {
    const hits = refs.filter((ref) => revised.has(ref)).length;
    const expected = refs.reduce((sum, ref) => sum + expectedFor(ref), 0) / refs.length;
    console.log(
      `${checkType.padEnd(28)}  ${String(refs.length).padStart(8)}  ${pct(hits / refs.length).padStart(9)}  ${pct(expected).padStart(14)}`,
    );
  }

  return rows;
}

interface SwapOutcome {
  from: string;
  to: string;
  learnedRate: number;
  pending: string[];
  applied: number;
}

function tallySwaps(
  label: string,
  outcomes: readonly SwapOutcome[],
  anyRevision: ReadonlySet<string>,
  expectedFor: (ref: string) => number,
): Record<string, unknown> {
  const refs = outcomes.flatMap((outcome) => outcome.pending);
  const applied = outcomes.reduce((sum, outcome) => sum + outcome.applied, 0);
  const revised = refs.filter((ref) => anyRevision.has(ref)).length;
  const expected = refs.reduce((sum, ref) => sum + expectedFor(ref), 0) / Math.max(refs.length, 1);
  const predicted =
    outcomes.reduce((sum, outcome) => sum + outcome.learnedRate * outcome.pending.length, 0) /
    Math.max(refs.length, 1);
  const verseRate = revised / Math.max(refs.length, 1);
  console.log(
    `${label.padEnd(14)}  ${String(outcomes.length).padStart(5)}  ${String(refs.length).padStart(6)}  ` +
      `${pct(predicted).padStart(9)}  ${pct(applied / Math.max(refs.length, 1)).padStart(7)}  ` +
      `${pct(verseRate).padStart(7)}  ${pct(expected).padStart(14)}  ${(verseRate / expected).toFixed(2)}x`,
  );
  return {
    label,
    swaps: outcomes.length,
    verseFlags: refs.length,
    predictedRate: predicted,
    swapApplied: applied / Math.max(refs.length, 1),
    verseRevised: verseRate,
    lengthMatched: expected,
  };
}

/** What happened, in the held-out books, to each verse a fired swap listed. */
function swapOutcomes(
  findings: readonly CheckFinding[],
  swaps: readonly RevisionSwap[],
  heldOut: readonly VerseRecord[],
  droppedByRef: ReadonlyMap<string, ReadonlySet<string>>,
): SwapOutcome[] {
  return findings
    .map((finding) => {
      const swap = swaps.find((candidate) => candidate.from === finding.evidence['from']);
      if (!swap) throw new Error(`Check fired a swap the measurement did not learn.`);
      const pending = heldOut
        .filter((verse) => revisionTokens(verse.draft ?? '').includes(swap.from))
        .map((verse) => verse.ref);
      if (pending.length !== finding.evidence['pendingCount']) {
        throw new Error(`Swap ${swap.from}: check listed a different verse count than recomputed.`);
      }
      const applied = pending.filter((ref) => droppedByRef.get(ref)?.has(swap.from)).length;
      return { from: swap.from, to: swap.to, learnedRate: swap.rate, pending, applied };
    })
    .sort((a, b) => b.learnedRate - a.learnedRate || b.pending.length - a.pending.length);
}

/** The swap queue tallied by rank and by learned rate, one printed row each. */
function tallySwapGroups(
  outcomes: readonly SwapOutcome[],
  anyRevision: ReadonlySet<string>,
  expectedFor: (ref: string) => number,
): { byDepth: Array<Record<string, unknown>>; byRate: Array<Record<string, unknown>> } {
  const byDepth = [
    ...SWAP_QUEUE_DEPTHS.filter((depth) => depth < outcomes.length),
    outcomes.length,
  ].map((depth) => tallySwaps(`top ${depth}`, outcomes.slice(0, depth), anyRevision, expectedFor));
  console.log('learned rate');
  const byRate = SWAP_RATE_BANDS.slice(0, -1).map((low, index) => {
    const high = SWAP_RATE_BANDS[index + 1]!;
    const band = outcomes.filter(
      (outcome) => outcome.learnedRate >= low && outcome.learnedRate < high,
    );
    return tallySwaps(
      `${low.toFixed(1)} to ${Math.min(high, 1).toFixed(1)}`,
      band,
      anyRevision,
      expectedFor,
    );
  });
  return { byDepth, byRate };
}

/** The strongest swaps, learned rate against what the held-out books did. */
function printSwapTable(outcomes: readonly SwapOutcome[]): void {
  console.log('\nfrom             to                learned  held-out  verses');
  for (const outcome of outcomes.slice(0, SWAP_QUEUE_DEPTHS.at(-1))) {
    console.log(
      `${outcome.from.padEnd(16)} ${outcome.to.padEnd(16)}  ${pct(outcome.learnedRate).padStart(7)}  ` +
        `${pct(outcome.applied / outcome.pending.length).padStart(8)}  ${String(outcome.pending.length).padStart(6)}`,
    );
  }
}

/**
 * Learns swaps from the training books, runs the swap check on the held-out
 * books' earlier text, and asks of each flagged verse whether the revisers
 * dropped the old word there. A verse counts once per swap that flags it.
 */
function measureSwaps(
  verses: readonly VerseRecord[],
  laterByRef: ReadonlyMap<string, string>,
  anyRevision: ReadonlySet<string>,
  tokensByRef: ReadonlyMap<string, number>,
): Record<string, unknown> {
  const training = verses.filter((verse) => SWAP_TRAINING_BOOKS.has(verse.book));
  const heldOut = verses.filter((verse) => !SWAP_TRAINING_BOOKS.has(verse.book));
  const swaps = deriveRevisionSwaps(
    training.map((verse) => ({
      earlier: verse.draft ?? '',
      later: laterByRef.get(verse.ref) ?? '',
    })),
  );
  const partlyRevised = verses.map((verse) =>
    SWAP_TRAINING_BOOKS.has(verse.book)
      ? { ...verse, revision: laterByRef.get(verse.ref) ?? null }
      : verse,
  );
  const findings = revisionSwapCheck.run({ verses: partlyRevised, terms: [] });

  const droppedByRef = new Map(
    heldOut.map((verse) => [
      verse.ref,
      new Set(revisionEdits(verse.draft ?? '', laterByRef.get(verse.ref) ?? '').dropped),
    ]),
  );
  const outcomes = swapOutcomes(findings, swaps, heldOut, droppedByRef);

  const heldOutRevised = heldOut.filter((verse) => anyRevision.has(verse.ref));
  const flagged = new Set(outcomes.flatMap((outcome) => outcome.pending));
  const drops = [...droppedByRef.values()].flatMap((dropped) => [...dropped]);
  const learned = new Set(swaps.map((swap) => swap.from));
  const expectedFor = lengthMatchedRate(anyRevision, verses, tokensByRef);

  console.log(
    `\n=== Revision swaps: learned from ${training.length} verses (${[...SWAP_TRAINING_BOOKS].join(' ')}), ` +
      `scored on ${heldOut.length} held-out verses ===`,
  );
  console.log(`${swaps.length} swaps learned, ${findings.length} fire on held-out books`);
  console.log('swaps by rank     swaps   flags  predicted  applied  revised  length-matched  lift');
  const { byDepth, byRate } = tallySwapGroups(outcomes, anyRevision, expectedFor);

  const distinctWords = heldOut.reduce(
    (sum, verse) => sum + new Set(revisionTokens(verse.draft ?? '')).size,
    0,
  );
  console.log(
    `baseline: a word picked at random from a held-out verse was dropped ${pct(drops.length / distinctWords)} of the time`,
  );
  const revisedFlagged = heldOutRevised.filter((verse) => flagged.has(verse.ref)).length;
  const dropsExplained = drops.filter((token) => learned.has(token)).length;
  console.log(
    `coverage: ${revisedFlagged} of ${heldOutRevised.length} revised held-out verses flagged ` +
      `(${pct(revisedFlagged / heldOutRevised.length)}); ${dropsExplained} of ${drops.length} dropped words ` +
      `explained by a learned swap (${pct(dropsExplained / drops.length)})`,
  );
  printSwapTable(outcomes);

  return {
    trainingBooks: [...SWAP_TRAINING_BOOKS],
    trainingVerses: training.length,
    heldOutVerses: heldOut.length,
    swapsLearned: swaps.length,
    swapsFiring: findings.length,
    byDepth,
    byRate,
    revisedVersesFlagged: revisedFlagged,
    revisedVersesHeldOut: heldOutRevised.length,
    droppedWordsExplained: dropsExplained,
    droppedWordsHeldOut: drops.length,
    randomWordDropped: drops.length / distinctWords,
  };
}

async function main(): Promise<void> {
  const vrefs = parseVref(await fetchCached('metadata/vref.txt', 'vref.txt'));
  const source = await fetchCached(`corpus/${SOURCE}.txt`, `${SOURCE}.txt`);
  const earlier = await fetchCached(`corpus/${EARLIER}.txt`, `${EARLIER}.txt`);
  const later = await fetchCached(`corpus/${LATER}.txt`, `${LATER}.txt`);

  const laterByRef = new Map(
    alignTranslations(vrefs, earlier, later).map((pair) => [pair.ref, pair.b]),
  );
  const verses = toVerses(alignTranslations(vrefs, source, earlier)).filter(
    (verse) => verse.draft && laterByRef.get(verse.ref),
  );

  const editsByRef = new Map<string, string[]>();
  const versesPerEdit = new Map<string, number>();
  const tokensByRef = new Map<string, number>();
  for (const verse of verses) {
    tokensByRef.set(verse.ref, tokenize(verse.draft ?? '').length);
    const { dropped, added } = revisionEdits(verse.draft ?? '', laterByRef.get(verse.ref) ?? '');
    const edits = [...dropped.map((t) => `-${t}`), ...added.map((t) => `+${t}`)];
    editsByRef.set(verse.ref, edits);
    for (const edit of new Set(edits)) versesPerEdit.set(edit, (versesPerEdit.get(edit) ?? 0) + 1);
  }
  const anyRevision = new Set<string>();
  const verseSpecific = new Set<string>();
  for (const [ref, edits] of editsByRef) {
    if (edits.length >= REVISED_MIN_EDITS) anyRevision.add(ref);
    const local = edits.filter((edit) => (versesPerEdit.get(edit) ?? 0) < SYSTEMIC_MIN_VERSES);
    if (local.length >= REVISED_MIN_EDITS) verseSpecific.add(ref);
  }

  const { findings } = runChecks({ verses, terms: [] });
  console.log(`${EARLIER} against ${LATER}, source ${SOURCE}, ${findings.length} findings`);
  const results: Record<string, unknown> = {};
  for (const [label, revised] of [
    ['any revision', anyRevision],
    ['verse-specific', verseSpecific],
  ] as const) {
    results[label] = report(label, revised, verses, tokensByRef, findings);
  }
  const swapResults = measureSwaps(verses, laterByRef, anyRevision, tokensByRef);

  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(
    path.join(DATA_DIR, 'revision-measurement.json'),
    JSON.stringify(
      {
        measuredAt: new Date().toISOString().slice(0, 10),
        source: SOURCE,
        earlier: EARLIER,
        later: LATER,
        verses: verses.length,
        revisedMinEdits: REVISED_MIN_EDITS,
        systemicMinVerses: SYSTEMIC_MIN_VERSES,
        anyRevision: { revised: anyRevision.size, depths: results['any revision'] },
        verseSpecific: { revised: verseSpecific.size, depths: results['verse-specific'] },
        revisionSwaps: swapResults,
      },
      null,
      2,
    ),
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
