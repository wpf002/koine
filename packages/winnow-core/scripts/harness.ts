/**
 * Corpus loading shared by the measurement scripts. Files are cached under
 * `$KOINE_DATA_DIR/ebible` so a rerun measures the same text offline.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

import { parseRef } from '@koine/usfm';
import type { alignTranslations } from '@koine/corpus';
import type { VerseRecord } from '@koine/types';

const EBIBLE = 'https://raw.githubusercontent.com/BibleNLP/ebible-corpus/main';
export const DATA_DIR = process.env['KOINE_DATA_DIR'] ?? './data';
const CACHE = path.join(DATA_DIR, 'ebible');

export async function fetchCached(remote: string, name: string): Promise<string> {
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

export function toVerses(pairs: ReturnType<typeof alignTranslations>): VerseRecord[] {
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

/** Deterministic PRNG so a run is reproducible and a regression is real. */
export function makeRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}
