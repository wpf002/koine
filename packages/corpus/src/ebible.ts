/**
 * eBible corpus loading.
 *
 * The BibleNLP eBible corpus is ~1,000 public-domain and openly-licensed Bible
 * translations, one plain-text file each, all line-aligned against a single
 * shared `vref.txt`. It is the largest freely usable parallel scripture corpus
 * there is, and it is the backing data for both Ford's corpus frequencies and
 * Winnow's source texts.
 *
 * Layout in the repository:
 *
 *   metadata/vref.txt        the reference list, one "BOOK C:V" per line
 *   corpus/<id>.txt          one translation, same number of lines
 *
 * A translation id looks like `ind-ind` or `eng-engwebp`: ISO 639-3 code,
 * hyphen, project code.
 *
 * Everything here treats line position as the only join key, and refuses to
 * proceed when two files disagree about how many lines they have. See
 * ./vref.ts for why that refusal matters more than it looks.
 */

/// <reference types="node" />
// The shared tsconfig does not name ambient type packages, and this is the one
// module in the package that touches the filesystem and the network, so the
// Node type reference is anchored here rather than in a global .d.ts.

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { assertAligned, splitLines, type VrefEntry } from './vref.js';

// ---------------------------------------------------------------------------
// Aligned verses
// ---------------------------------------------------------------------------

/** One verse of one translation, with the reference recovered from the vref list. */
export interface AlignedVerse {
  /** Normalized "MAT 5:9". */
  ref: string;
  /** Canonical whole-Bible sort key, from @koine/usfm. */
  ordinal: number;
  text: string;
}

/** One verse present in two translations at once. */
export interface ParallelVerse {
  ref: string;
  ordinal: number;
  a: string;
  b: string;
  /**
   * When a translation bridges several verses into one, this is the span that
   * was merged to produce the pair, e.g. "ROM 1:1-7". Absent for a 1:1 pair.
   *
   * A caller comparing lengths MUST respect this: the merged side holds the
   * content of every verse in the span, so comparing it against a single
   * verse of the other side is the wrong comparison.
   */
  mergedSpan?: string;
  /** Number of vref lines this pair consumed. 1 for an ordinary pair. */
  verseCount: number;
}

/**
 * The sentinel the eBible corpus writes on a verse whose text was merged into
 * an earlier verse.
 *
 * Translations that restructure sentences across verse boundaries are common,
 * and meaning-based translations do it constantly: an Indonesian edition in
 * the corpus carries 714 of these. The marker is NOT verse text. Treating it
 * as text is quietly destructive in both directions — the verse holding the
 * merged content looks many times too long, and every bridged verse after it
 * looks like a one-word draft. Both then read as structural defects that are
 * not there.
 */
export const RANGE_SENTINEL = '<range>';

export function isRangeMarker(line: string): boolean {
  return line.trim() === RANGE_SENTINEL;
}

/** What a single line of a translation file means. */
type LineKind = 'text' | 'absent' | 'range';

function classify(line: string | undefined): LineKind {
  const value = (line ?? '').trim();
  if (value.length === 0) return 'absent';
  if (value === RANGE_SENTINEL) return 'range';
  return 'text';
}

export interface AlignOptions {
  /**
   * Refuse to align files whose line counts differ (default). Turning this off
   * is only reasonable for hand-made test fixtures; on real corpus files a
   * mismatch means the two files are from different revisions and every verse
   * after the first divergence would be mislabelled.
   */
  strict?: boolean;
  /** Label used in error messages. */
  label?: string;
  /**
   * Merge bridged verse spans into one pair (default). When a translation
   * bridges MAT 5:1-3, the other side's three verses are concatenated and
   * compared against the one merged verse, which is the only comparison that
   * means anything. Turn this off only to inspect the raw line structure.
   */
  mergeRanges?: boolean;
}

/**
 * Attach references to a translation file.
 *
 * Empty lines are dropped, because in this format an empty line means "this
 * translation does not contain this verse" — a Deuterocanon-free Bible has
 * thousands of them, and a New Testament only has ~8,000 non-empty lines out
 * of ~41,000. Dropping them here is safe precisely because the reference has
 * already been recovered from the line's position; nothing downstream depends
 * on the array index any more.
 *
 * Lines whose vref entry is `null` (an unparseable reference) are dropped too:
 * there is no reference to attach, and inventing one would be worse than
 * losing the verse.
 */
export function parseAlignedText(
  vrefs: readonly VrefEntry[],
  text: string,
  options: AlignOptions = {},
): AlignedVerse[] {
  const strict = options.strict ?? true;
  if (strict) assertAligned(vrefs, text, options.label ?? 'translation');

  const lines = splitLines(text);
  const limit = Math.min(lines.length, vrefs.length);
  const verses: AlignedVerse[] = [];

  for (let i = 0; i < limit; i++) {
    const entry = vrefs[i];
    if (!entry) continue;
    const raw = lines[i] ?? '';
    const kind = classify(raw);
    // 'absent' means the translation lacks the verse. 'range' means the text
    // lives on an earlier verse. Neither carries text of its own, and emitting
    // the sentinel as a one-token verse is how it ends up misread as a defect.
    if (kind !== 'text') continue;
    verses.push({ ref: entry.ref, ordinal: entry.ordinal, text: raw.trim() });
  }

  return verses;
}

/**
 * Verses present in both translations, in canonical order.
 *
 * Matching is by line index, not by reference string, because that is what the
 * format guarantees. Duplicate references in a vref list (some versification
 * merges produce them) therefore pair up correctly instead of collapsing.
 */
export function alignTranslations(
  vrefs: readonly VrefEntry[],
  a: string,
  b: string,
  options: AlignOptions = {},
): ParallelVerse[] {
  const strict = options.strict ?? true;
  if (strict) {
    assertAligned(vrefs, a, `${options.label ?? 'translation'} A`);
    assertAligned(vrefs, b, `${options.label ?? 'translation'} B`);
  }

  const linesA = splitLines(a);
  const linesB = splitLines(b);
  const limit = Math.min(vrefs.length, linesA.length, linesB.length);
  const merge = options.mergeRanges ?? true;

  const pairs: ParallelVerse[] = [];
  for (let i = 0; i < limit; i++) {
    const entry = vrefs[i];
    if (!entry) continue;

    const kindA = classify(linesA[i]);
    const kindB = classify(linesB[i]);

    // A span's content sits on its first verse, so a 'range' line here means
    // the head was already consumed (or is missing on this side). Either way
    // there is nothing to pair.
    if (kindA !== 'text' || kindB !== 'text') continue;

    if (!merge) {
      pairs.push({
        ref: entry.ref,
        ordinal: entry.ordinal,
        a: linesA[i]!.trim(),
        b: linesB[i]!.trim(),
        verseCount: 1,
      });
      continue;
    }

    // Walk forward over any bridged verses. Either side may bridge, so the
    // span runs to the furthest extent of the two runs.
    let end = i;
    for (let j = i + 1; j < limit; j++) {
      const nextA = classify(linesA[j]);
      const nextB = classify(linesB[j]);
      if (nextA !== 'range' && nextB !== 'range') break;
      // A bridged verse on one side must not be paired with real text on the
      // other, so the span absorbs it and both sides are concatenated.
      end = j;
    }

    if (end === i) {
      pairs.push({
        ref: entry.ref,
        ordinal: entry.ordinal,
        a: linesA[i]!.trim(),
        b: linesB[i]!.trim(),
        verseCount: 1,
      });
      continue;
    }

    const textA: string[] = [];
    const textB: string[] = [];
    for (let j = i; j <= end; j++) {
      if (classify(linesA[j]) === 'text') textA.push(linesA[j]!.trim());
      if (classify(linesB[j]) === 'text') textB.push(linesB[j]!.trim());
    }

    const last = vrefs[end];
    const span =
      last && last.ref !== entry.ref
        ? `${entry.ref}-${last.ref.split(':')[1] ?? last.ref}`
        : entry.ref;

    pairs.push({
      ref: entry.ref,
      ordinal: entry.ordinal,
      a: textA.join(' '),
      b: textB.join(' '),
      mergedSpan: span,
      verseCount: end - i + 1,
    });

    i = end;
  }

  return pairs;
}

/** Counts of each line kind, for sanity-checking a freshly downloaded file. */
export interface TranslationShape {
  lines: number;
  text: number;
  absent: number;
  ranges: number;
}

export function describeTranslation(text: string): TranslationShape {
  const lines = splitLines(text);
  const shape: TranslationShape = { lines: lines.length, text: 0, absent: 0, ranges: 0 };
  for (const line of lines) {
    const kind = classify(line);
    if (kind === 'text') shape.text++;
    else if (kind === 'range') shape.ranges++;
    else shape.absent++;
  }
  return shape;
}

// ---------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------

/** Raw file host for the corpus. Override in tests or to point at a mirror. */
export const EBIBLE_BASE_URL = 'https://raw.githubusercontent.com/BibleNLP/ebible-corpus/main';

/** Path of the shared reference list within the corpus. */
export const EBIBLE_VREF_PATH = 'metadata/vref.txt';

/** Directory within the corpus holding one text file per translation. */
export const EBIBLE_CORPUS_PATH = 'corpus';

/** Every failure mode of a corpus fetch, so callers can branch on one type. */
export type EBibleErrorKind =
  'invalid-id' | 'network' | 'http-status' | 'empty-body' | 'cache-write' | 'cache-read';

/**
 * A corpus fetch failed. Always thrown, never returned, and never accompanied
 * by a half-written cache file: a caller that catches this can retry safely.
 */
export class EBibleFetchError extends Error {
  override readonly name = 'EBibleFetchError';
  readonly kind: EBibleErrorKind;
  readonly url: string | undefined;
  readonly status: number | undefined;

  constructor(
    kind: EBibleErrorKind,
    message: string,
    details: { url?: string; status?: number; cause?: unknown } = {},
  ) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.kind = kind;
    this.url = details.url;
    this.status = details.status;
  }
}

/** Minimal shape of `fetch`, so tests can pass a stub without DOM types. */
export type FetchLike = (
  input: string,
  init?: { signal?: AbortSignal },
) => Promise<{
  ok: boolean;
  status: number;
  statusText: string;
  text(): Promise<string>;
}>;

export interface FetchOptions {
  /** Defaults to {@link EBIBLE_BASE_URL}. */
  baseUrl?: string;
  /**
   * Cache root. Defaults to `$KOINE_DATA_DIR` (itself defaulting to `./data`).
   * Files land in `<dataDir>/ebible/`.
   */
  dataDir?: string;
  /**
   * `use` (default) reads the cache when present and writes it after a fetch.
   * `refresh` always fetches and rewrites the cache.
   * `bypass` always fetches and never touches disk.
   */
  cache?: 'use' | 'refresh' | 'bypass';
  /** Abort the request after this many milliseconds. Default 60s. */
  timeoutMs?: number;
  /** Injected for tests. Defaults to the global `fetch`. */
  fetchImpl?: FetchLike;
  signal?: AbortSignal;
}

/** A corpus file, with enough provenance to debug a bad load. */
export interface EBibleFile {
  /** Translation id, or `"vref"` for the reference list. */
  id: string;
  url: string;
  text: string;
  lines: number;
  fromCache: boolean;
  /** Where it was cached, or `null` when caching was bypassed. */
  cachePath: string | null;
}

/**
 * Translation ids are used as filenames and as URL path segments, so they are
 * validated rather than escaped. Anything outside this shape is a bug or an
 * attempted traversal, and either way should not reach the filesystem.
 */
const TRANSLATION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export function isValidTranslationId(id: string): boolean {
  return TRANSLATION_ID.test(id);
}

function dataDirOf(options: FetchOptions): string {
  return resolve(options.dataDir ?? process.env['KOINE_DATA_DIR'] ?? './data');
}

function cachePathFor(id: string, options: FetchOptions): string {
  return join(dataDirOf(options), 'ebible', `${id}.txt`);
}

/**
 * Download a corpus file, using the on-disk cache when allowed.
 *
 * Failure is total: on any error this throws {@link EBibleFetchError} and
 * leaves no cache entry behind. In particular the cache is written by writing
 * a temporary file and renaming it, so a process killed mid-download cannot
 * leave a truncated file that a later run would happily treat as a complete
 * translation — which, in a format where line count is the only integrity
 * signal, would silently mislabel every verse that survived.
 */
async function fetchCorpusFile(
  id: string,
  relativePath: string,
  options: FetchOptions,
): Promise<EBibleFile> {
  const mode = options.cache ?? 'use';
  const base = (options.baseUrl ?? EBIBLE_BASE_URL).replace(/\/+$/, '');
  const url = `${base}/${relativePath}`;
  const cachePath = mode === 'bypass' ? null : cachePathFor(id, options);

  if (cachePath && mode === 'use') {
    const cached = await readCache(cachePath);
    if (cached !== null) {
      return {
        id,
        url,
        text: cached,
        lines: splitLines(cached).length,
        fromCache: true,
        cachePath,
      };
    }
  }

  const text = await download(url, options);
  if (cachePath) await writeCache(cachePath, text);

  return { id, url, text, lines: splitLines(text).length, fromCache: false, cachePath };
}

async function readCache(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return null;
    throw new EBibleFetchError(
      'cache-read',
      `Could not read the corpus cache at ${path}: ${code}`,
      {
        cause: error,
      },
    );
  }
}

async function writeCache(path: string, text: string): Promise<void> {
  const temp = `${path}.${process.pid}.${Date.now()}.tmp`;
  try {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(temp, text, 'utf8');
    await rename(temp, path);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined);
    throw new EBibleFetchError('cache-write', `Could not cache the corpus file at ${path}.`, {
      cause: error,
    });
  }
}

async function download(url: string, options: FetchOptions): Promise<string> {
  const doFetch = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike | undefined);
  if (!doFetch) {
    throw new EBibleFetchError('network', 'No global fetch is available; pass options.fetchImpl.', {
      url,
    });
  }

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 60_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = (): void => controller.abort();
  options.signal?.addEventListener('abort', onAbort);

  try {
    let response: Awaited<ReturnType<FetchLike>>;
    try {
      response = await doFetch(url, { signal: controller.signal });
    } catch (error) {
      throw new EBibleFetchError(
        'network',
        `Could not reach the eBible corpus at ${url}: ${error instanceof Error ? error.message : String(error)}`,
        { url, cause: error },
      );
    }

    if (!response.ok) {
      throw new EBibleFetchError(
        'http-status',
        `The eBible corpus returned ${response.status} ${response.statusText} for ${url}. ` +
          'Check the translation id against the corpus listing.',
        { url, status: response.status },
      );
    }

    let text: string;
    try {
      text = await response.text();
    } catch (error) {
      throw new EBibleFetchError('network', `The download of ${url} was interrupted.`, {
        url,
        cause: error,
      });
    }

    // A zero-length body is never a valid corpus file, and caching one would
    // poison every later run. Treat it as a failed download.
    if (text.trim().length === 0) {
      throw new EBibleFetchError(
        'empty-body',
        `The eBible corpus returned an empty file for ${url}.`,
        {
          url,
        },
      );
    }

    return text;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Download one translation, e.g. `fetchTranslation('ind-ind')`.
 *
 * Throws {@link EBibleFetchError} on any failure. Never returns a partial file.
 */
export async function fetchTranslation(
  id: string,
  options: FetchOptions = {},
): Promise<EBibleFile> {
  if (!isValidTranslationId(id)) {
    throw new EBibleFetchError(
      'invalid-id',
      `"${id}" is not a valid eBible translation id. Expected something like "ind-ind" or "eng-engwebp".`,
    );
  }
  return fetchCorpusFile(id, `${EBIBLE_CORPUS_PATH}/${id}.txt`, options);
}

/** Download the shared reference list that every translation aligns against. */
export async function fetchVref(options: FetchOptions = {}): Promise<EBibleFile> {
  return fetchCorpusFile('vref', EBIBLE_VREF_PATH, options);
}

/** URL a given translation id would be fetched from. Useful in error messages. */
export function translationUrl(id: string, baseUrl: string = EBIBLE_BASE_URL): string {
  return `${baseUrl.replace(/\/+$/, '')}/${EBIBLE_CORPUS_PATH}/${id}.txt`;
}

/** Download the corpus's list of translations (`metadata/translations.csv`). */
export async function fetchTranslationList(options: FetchOptions = {}): Promise<EBibleFile> {
  return fetchCorpusFile('translations', 'metadata/translations.csv', options);
}
