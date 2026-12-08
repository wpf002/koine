/**
 * Winnow's measurement harness.
 *
 * Run this before and after any change to a check or a threshold. A check is
 * a claim about what deserves a human's attention, and the only way to know
 * whether a change improved it is to measure both halves:
 *
 *   false positives  how much a published, already-checked translation gets
 *                    flagged. Anything above ~2% is a queue nobody will read.
 *   recall           how much of a known set of defects it actually finds,
 *                    and how near the top of the queue they land.
 *
 * Usage:
 *   pnpm --filter @koine/winnow-core exec tsx scripts/measure.ts
 *   pnpm --filter @koine/winnow-core exec tsx scripts/measure.ts --quick
 *
 * HOLD-OUT DISCIPLINE
 *
 * Indonesian is the diagnostic pair. Swahili, Tagalog and Spanish are held
 * out. If you tune a threshold, tune it while looking at Indonesian only, then
 * run the full set. A fix that only helps the pair you tuned on is not a fix.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

import { parseRef, tokenize } from '@koine/usfm';
import { alignTranslations, parseVref } from '@koine/corpus';
import type { CheckContext, TermRecord, VerseRecord } from '@koine/types';
import { PARALLEL_PASSAGES, runChecks } from '../src/index.js';

const EBIBLE = 'https://raw.githubusercontent.com/BibleNLP/ebible-corpus/main';
const DATA_DIR = process.env['KOINE_DATA_DIR'] ?? './data';
const CACHE = path.join(DATA_DIR, 'ebible');

const SOURCE = 'eng-engwebp';
const TARGETS = [
  { id: 'ind-ind', label: 'Indonesian', heldOut: false },
  { id: 'swh-swhonen', label: 'Swahili', heldOut: true },
  { id: 'tgl-tglulb', label: 'Tagalog', heldOut: true },
  { id: 'spa-spabes', label: 'Spanish', heldOut: true },
];
/** The injection study runs on one held-out pair. */
const INJECTION_TARGET = 'spa-spabes';

async function fetchCached(remote: string, name: string): Promise<string> {
  await mkdir(CACHE, { recursive: true });
  const file = path.join(CACHE, name);
  if (existsSync(file)) return readFile(file, 'utf8');
  process.stdout.write(`  fetching ${name} ... `);
  const response = await fetch(`${EBIBLE}/${remote}`);
  if (!response.ok) throw new Error(`${response.status} for ${remote}`);
  const text = await response.text();
  await writeFile(file, text, 'utf8');
  console.log('ok');
  return text;
}

function toVerses(pairs: ReturnType<typeof alignTranslations>): VerseRecord[] {
  const out: VerseRecord[] = [];
  for (const p of pairs) {
    const r = parseRef(p.ref);
    if (!r) continue;
    out.push({
      id: p.ref,
      ref: p.ref,
      book: r.book,
      chapter: r.chapter,
      verse: r.verse,
      ordinal: r.ordinal,
      source: p.a,
      draft: p.b,
      backTrans: null,
    });
  }
  return out;
}

/**
 * Derive a term list by co-occurrence, standing in for a team's approved
 * renderings. Dice over verse sets, which is the standard cheap measure.
 *
 * This is NOT equivalent to a real term list, and the gap matters: measured
 * against Spanish, a derived list roughly halved queue precision, because even
 * a term rendered consistently 98% of the time has dozens of legitimate
 * exceptions at scale. Reported separately for exactly that reason.
 */
function deriveTerms(verses: VerseRecord[], limit = 40): TermRecord[] {
  const STOP = new Set(
    ('the of and to in a that he for it with was his they be as not but is him them which this my me all so' +
      ' then when there were from have had will shall you your their her she we our are on at by out up into' +
      ' if no do did who what').split(' '),
  );

  const srcSets = new Map<string, Set<number>>();
  const drfSets = new Map<string, Set<number>>();
  verses.forEach((v, i) => {
    for (const t of new Set(tokenize(v.source).map((x) => x.toLowerCase()))) {
      if (STOP.has(t) || t.length < 4) continue;
      (srcSets.get(t) ?? srcSets.set(t, new Set()).get(t)!).add(i);
    }
    if (!v.draft) return;
    for (const t of new Set(tokenize(v.draft).map((x) => x.toLowerCase()))) {
      if (t.length < 4) continue;
      (drfSets.get(t) ?? drfSets.set(t, new Set()).get(t)!).add(i);
    }
  });

  const scored: Array<TermRecord & { dice: number }> = [];
  for (const [src, a] of srcSets) {
    if (a.size < 150 || a.size > 2500) continue;
    let best: { token: string; dice: number } | null = null;
    for (const [drf, b] of drfSets) {
      if (b.size < 100 || b.size > 4000) continue;
      const [small, large] = a.size < b.size ? [a, b] : [b, a];
      let inter = 0;
      for (const i of small) if (large.has(i)) inter++;
      if (inter < 80) continue;
      const dice = (2 * inter) / (a.size + b.size);
      if (!best || dice > best.dice) best = { token: drf, dice };
    }
    if (best && best.dice >= 0.5) {
      scored.push({ sourceLemma: src, gloss: null, approved: [best.token], rejected: [], dice: best.dice });
    }
  }
  scored.sort((x, y) => y.dice - x.dice);
  return scored.slice(0, limit).map(({ dice: _dice, ...t }) => t);
}

/** Deterministic PRNG so a run is reproducible and a regression is real. */
function makeRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

const PER_TYPE = 50;

function inject(base: VerseRecord[]): { verses: VerseRecord[]; truth: Map<string, string> } {
  const rand = makeRandom(20261208);
  const verses = base.map((v) => ({ ...v }));
  const byRef = new Map(verses.map((v) => [v.ref, v]));
  const truth = new Map<string, string>();
  const used = new Set<string>();

  const eligible = verses.filter(
    (v) => v.draft && tokenize(v.draft).length >= 14 && tokenize(v.source).length >= 14,
  );
  const claim = (): VerseRecord | null => {
    for (let i = 0; i < 500; i++) {
      const v = eligible[Math.floor(rand() * eligible.length)]!;
      if (!used.has(v.ref)) {
        used.add(v.ref);
        return v;
      }
    }
    return null;
  };

  // Omission: drop roughly two thirds of the draft.
  for (let i = 0; i < PER_TYPE; i++) {
    const v = claim();
    if (!v) break;
    const toks = tokenize(v.draft!);
    v.draft = toks.slice(0, Math.max(2, Math.floor(toks.length * 0.3))).join(' ');
    truth.set(v.ref, 'STRUCTURAL_OMISSION');
  }
  // Addition: an over-explaining draft.
  for (let i = 0; i < PER_TYPE; i++) {
    const v = claim();
    if (!v) break;
    v.draft = `${v.draft} ${v.draft}`;
    truth.set(v.ref, 'STRUCTURAL_ADDITION');
  }
  // Untranslated: the source left in the draft column.
  for (let i = 0; i < PER_TYPE; i++) {
    const v = claim();
    if (!v) break;
    v.draft = v.source;
    truth.set(v.ref, 'UNTRANSLATED');
  }
  // Encoding: a replacement character from a bad import.
  for (let i = 0; i < PER_TYPE; i++) {
    const v = claim();
    if (!v) break;
    const toks = v.draft!.split(' ');
    const at = Math.floor(rand() * toks.length);
    toks[at] = `${toks[at]}�`;
    v.draft = toks.join(' ');
    truth.set(v.ref, 'ENCODING');
  }
  // Parallel passage: reorder one side of a registered pair. Chosen because a
  // reordering is invisible to set-based comparison, which is what made the
  // order-blindness in this check measurable in the first place.
  let parallel = 0;
  for (const pp of PARALLEL_PASSAGES) {
    if (parallel >= 20) break;
    const a = byRef.get(pp.a);
    const b = byRef.get(pp.b);
    if (!a?.draft || !b?.draft || used.has(a.ref)) continue;
    if (tokenize(a.draft).length < 8) continue;
    used.add(a.ref);
    a.draft = tokenize(a.draft).reverse().join(' ');
    truth.set(a.ref, 'PARALLEL_PASSAGE_MISMATCH');
    parallel++;
  }

  return { verses, truth };
}

async function main(): Promise<void> {
  const quick = process.argv.includes('--quick');
  const targets = quick ? TARGETS.slice(0, 1) : TARGETS;

  console.log('loading corpus');
  const vrefs = parseVref(await fetchCached('metadata/vref.txt', 'vref.txt'));
  const sourceText = await fetchCached(`corpus/${SOURCE}.txt`, `${SOURCE}.txt`);

  console.log('\n=== false positives on published translations ===');
  console.log('target        held out   verses  findings     rate');
  const fpRows: Array<Record<string, unknown>> = [];

  for (const t of targets) {
    const targetText = await fetchCached(`corpus/${t.id}.txt`, `${t.id}.txt`);
    const verses = toVerses(alignTranslations(vrefs, sourceText, targetText));
    const result = runChecks({ verses, terms: [] });
    const rate = (result.findings.length / verses.length) * 100;
    console.log(
      `${t.label.padEnd(13)} ${(t.heldOut ? 'yes' : 'no').padEnd(10)} ${String(verses.length).padStart(6)} ` +
        `${String(result.findings.length).padStart(9)} ${rate.toFixed(2).padStart(7)}%`,
    );
    fpRows.push({ target: t.id, label: t.label, heldOut: t.heldOut, verses: verses.length, findings: result.findings.length, ratePct: Number(rate.toFixed(3)) });
  }

  console.log('\n=== recall against injected defects ===');
  const injText = await fetchCached(`corpus/${INJECTION_TARGET}.txt`, `${INJECTION_TARGET}.txt`);
  const base = toVerses(alignTranslations(vrefs, sourceText, injText));
  const { verses: dirty, truth } = inject(base);
  console.log(`base ${base.length} verses, ${truth.size} defects injected`);

  const terms = deriveTerms(base);
  console.log(`derived term list: ${terms.length} terms`);

  const report = (ctx: CheckContext, label: string, relevant: Map<string, string>): void => {
    const result = runChecks(ctx);
    const found = new Map<string, string[]>();
    for (const f of result.findings) {
      (found.get(f.ref) ?? found.set(f.ref, []).get(f.ref)!).push(f.checkType);
    }

    console.log(`\n--- ${label}: ${result.findings.length} findings ---`);
    const perType = new Map<string, { total: number; hit: number }>();
    for (const [ref, type] of relevant) {
      const s = perType.get(type) ?? { total: 0, hit: 0 };
      s.total++;
      if (found.has(ref)) s.hit++;
      perType.set(type, s);
    }
    for (const [type, s] of [...perType].sort()) {
      console.log(`  ${type.padEnd(28)} ${s.hit}/${s.total}`);
    }
    const hits = [...perType.values()].reduce((a, s) => a + s.hit, 0);
    const total = [...perType.values()].reduce((a, s) => a + s.total, 0);
    console.log(`  recall ${hits}/${total} = ${((hits / total) * 100).toFixed(1)}%`);

    console.log('  depth   recall  precision');
    for (const k of [50, 100, 200, 300, 500]) {
      const slice = result.findings.slice(0, k);
      if (slice.length === 0) continue;
      const refs = new Set(slice.map((f) => f.ref));
      let hit = 0;
      for (const ref of relevant.keys()) if (refs.has(ref)) hit++;
      const tp = slice.filter((f) => relevant.has(f.ref)).length;
      console.log(
        `  ${String(k).padStart(5)}  ${((hit / total) * 100).toFixed(1).padStart(6)}%  ${((tp / slice.length) * 100).toFixed(1).padStart(8)}%`,
      );
    }
  };

  const withoutTerms = new Map([...truth].filter(([, t]) => t !== 'TERM_INCONSISTENCY'));
  report({ verses: dirty, terms: [] }, 'deterministic checks only', withoutTerms);
  report({ verses: dirty, terms }, 'with a machine-derived term list', truth);

  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(
    path.join(DATA_DIR, 'measurements.json'),
    JSON.stringify({ measuredAt: new Date().toISOString().slice(0, 10), source: SOURCE, falsePositives: fpRows, injected: truth.size }, null, 2),
  );
  console.log(`\nwrote ${DATA_DIR}/measurements.json`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
