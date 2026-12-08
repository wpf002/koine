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
 * when it is not a respelling of a token on the other side; a verse counts as
 * revised when at least REVISED_MIN_EDITS such tokens were added, dropped or
 * replaced. That threshold was fixed before the first run and not moved.
 *
 * The first run showed most "revised" verses came from project-wide
 * replacements: one word for "men" became a word for "men and women" in
 * about 550 verses, and the loanword "plan" was dropped from 307. Those are
 * term decisions made once for the whole book, which no verse-level check
 * predicts. So two definitions are reported. "Any revision" counts them;
 * "verse-specific" ignores a token change that recurs in SYSTEMIC_MIN_VERSES
 * or more verses. The second was added after seeing the first, which is
 * stated here because it is the kind of choice that can flatter a result.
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
import { foldCase, tokenize } from '@koine/usfm';
import { runChecks } from '../src/index.js';
import { DATA_DIR, fetchCached, toVerses } from './harness.js';

const SOURCE = 'eng-engwebp';
const EARLIER = 'msy-msy';
const LATER = 'msy-msy2020';

/** About a phrase. Smaller counts catch punctuation-driven token splits. */
const REVISED_MIN_EDITS = 3;
/** Two tokens this similar are one word respelled, not a revision. */
const RESPELLING_SIMILARITY = 0.75;
/** A token added or dropped in this many verses is a project-wide decision. */
const SYSTEMIC_MIN_VERSES = 10;
const DEPTHS = [25, 50, 100];
const LENGTH_BANDS = 10;

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const substitution = (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      current.push(Math.min((previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1, substitution));
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}

function similarity(a: string, b: string): number {
  return 1 - editDistance(a, b) / Math.max(a.length, b.length, 1);
}

/** Tokens on each side that the longest common subsequence leaves unmatched. */
function unmatchedTokens(a: string[], b: string[]): { left: string[]; right: string[] } {
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const row = table[i]!;
      row[j] =
        a[i] === b[j]
          ? (table[i + 1]![j + 1] ?? 0) + 1
          : Math.max(table[i + 1]![j] ?? 0, row[j + 1] ?? 0);
    }
  }
  const left: string[] = [];
  const right: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else if ((table[i + 1]![j] ?? 0) >= (table[i]![j + 1] ?? 0)) {
      left.push(a[i++]!);
    } else {
      right.push(b[j++]!);
    }
  }
  left.push(...a.slice(i));
  right.push(...b.slice(j));
  return { left, right };
}

/** Tokens dropped and added between two editions of a verse, respellings removed. */
function revisionEdits(earlier: string, later: string): { dropped: string[]; added: string[] } {
  const words = (text: string) => tokenize(text).map(foldCase);
  const { left, right } = unmatchedTokens(words(earlier), words(later));
  const added = [...right];
  const dropped: string[] = [];
  for (const token of left) {
    const index = added.findIndex((other) => similarity(token, other) >= RESPELLING_SIMILARITY);
    if (index < 0) dropped.push(token);
    else added.splice(index, 1);
  }
  return { dropped, added };
}

function lengthBand(tokens: number, cuts: number[]): number {
  const band = cuts.findIndex((cut) => tokens <= cut);
  return band < 0 ? cuts.length : band;
}

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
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
  const expectedFor = (ref: string) => {
    const band = lengthBand(tokensByRef.get(ref) ?? 0, cuts);
    return (bandRevised[band] ?? 0) / Math.max(bandTotals[band] ?? 0, 1);
  };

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
