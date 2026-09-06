/**
 * vref.txt parsing.
 *
 * The eBible corpus (https://github.com/BibleNLP/ebible-corpus) publishes one
 * plain-text file per translation. Those files carry no references at all.
 * Instead every translation file has exactly the same number of lines as a
 * single shared `vref.txt`, and line N of any translation is the text of the
 * verse named on line N of `vref.txt`.
 *
 * That is the whole format, and the whole risk. There is no self-describing
 * record, no delimiter, no checksum: alignment is positional and nothing else.
 * A verse a translation does not contain is present as an EMPTY LINE, not as a
 * missing line. So if anything in this module silently drops a line, every
 * reference after it is wrong, quietly, for the rest of the Bible — the corpus
 * still parses, the text is still readable, and Genesis 1:2 is now labelled
 * Genesis 1:1.
 *
 * Therefore the rule everything here obeys:
 *
 *   parseVref(text).length === number of lines in text
 *
 * A blank line or a reference we cannot parse becomes a `null` PLACEHOLDER at
 * its own index rather than being skipped. Callers see the gap and can decide
 * what to do; nothing downstream shifts.
 */

import { parseRef, type ParsedRef } from '@koine/usfm';

/**
 * One line of a vref file: the parsed reference, or `null` when the line was
 * blank or unparseable. The index is the alignment key, so the `null` matters
 * as much as the hit.
 */
export type VrefEntry = ParsedRef | null;

/** What a vref file looked like, for logging and sanity checks. */
export interface VrefStats {
  /** Total lines, which is also the line count every aligned text must have. */
  lines: number;
  /** Lines that yielded a reference. */
  parsed: number;
  /** Lines that were empty or whitespace only. */
  blank: number;
  /** Non-empty lines that `parseRef` rejected. */
  unparseable: number;
  /** The first few unparseable lines, with 1-based line numbers, for debugging. */
  samples: Array<{ line: number; raw: string }>;
}

/**
 * Split a text file into lines without inventing or losing one.
 *
 * Handles CRLF, and drops exactly one trailing newline (the POSIX
 * end-of-file newline) so that "a\nb\n" is two lines, not three. A file that
 * genuinely ends in a blank line ("a\nb\n\n") still yields three.
 */
export function splitLines(text: string): string[] {
  // An empty file is zero lines. A file holding a single newline is one empty
  // line, and in a translation file that empty line means a real verse the
  // translation does not contain, so the two cases must not be conflated.
  if (text.length === 0) return [];
  const normalized = text.replace(/\r\n?/g, '\n');
  const body = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized;
  return body.split('\n');
}

/**
 * Parse a vref.txt into one entry per line.
 *
 * The returned array is index-aligned with the file: `entries[i]` describes
 * line `i + 1`. Never filters. See the module comment for why.
 */
export function parseVref(text: string): VrefEntry[] {
  return splitLines(text).map((line) => {
    const trimmed = line.trim();
    if (trimmed.length === 0) return null;
    return parseRef(trimmed);
  });
}

/** Describe a parsed vref file. Cheap, and worth logging on every load. */
export function vrefStats(text: string, sampleLimit = 5): VrefStats {
  const lines = splitLines(text);
  const stats: VrefStats = {
    lines: lines.length,
    parsed: 0,
    blank: 0,
    unparseable: 0,
    samples: [],
  };

  for (const [i, line] of lines.entries()) {
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      stats.blank++;
      continue;
    }
    if (parseRef(trimmed)) {
      stats.parsed++;
      continue;
    }
    stats.unparseable++;
    if (stats.samples.length < sampleLimit) {
      stats.samples.push({ line: i + 1, raw: trimmed });
    }
  }

  return stats;
}

/**
 * Assert that a translation file can be aligned against these references.
 *
 * Call this before trusting any line-indexed read. A mismatch means one of the
 * two files is from a different corpus revision, and continuing would silently
 * mislabel verses rather than fail.
 */
export function assertAligned(vrefs: readonly VrefEntry[], text: string, label = 'translation'): void {
  const lines = splitLines(text).length;
  if (lines !== vrefs.length) {
    throw new VrefAlignmentError(
      `${label} has ${lines} lines but the vref list has ${vrefs.length}. ` +
        'These files are not from the same corpus revision; refusing to align them.',
      vrefs.length,
      lines,
    );
  }
}

/** Thrown when a translation file's line count does not match the vref list. */
export class VrefAlignmentError extends Error {
  override readonly name = 'VrefAlignmentError';
  constructor(
    message: string,
    readonly expectedLines: number,
    readonly actualLines: number,
  ) {
    super(message);
  }
}

/** Index of normalized reference -> line number (0-based). Duplicates keep the first. */
export function buildRefIndex(vrefs: readonly VrefEntry[]): Map<string, number> {
  const index = new Map<string, number>();
  for (const [i, entry] of vrefs.entries()) {
    if (!entry) continue;
    if (!index.has(entry.ref)) index.set(entry.ref, i);
  }
  return index;
}
