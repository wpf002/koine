/**
 * Validating a field team's wordlist before it reaches the donor ranking.
 *
 * A wordlist row is the only linguistic evidence Ford has for a target, and
 * `compareWordlists` scores whatever it is given. So a row that cannot be
 * trusted (unknown concept, empty or overlong form) is rejected with a reason
 * rather than guessed at, and duplicates are collapsed so a pasted-twice list
 * does not count twice.
 */

/** One CSV record, header name to cell value. */
export type WordlistRecord = Readonly<Record<string, string>>;

export interface WordlistEntryInput {
  conceptKey: string;
  form: string;
  ipa: string | null;
}

export interface RejectedWordlistRow {
  /** 1-based data row, not counting the header. */
  row: number;
  reason: string;
}

export interface ParsedWordlist {
  entries: WordlistEntryInput[];
  rejected: RejectedWordlistRow[];
  duplicates: number;
}

/** Longer than any orthographic word; a longer cell is a phrase or a pasting error. */
export const MAX_FORM_LENGTH = 64;

const CONCEPT_COLUMNS = ['concept', 'conceptkey', 'concept_key', 'key'];
const FORM_COLUMNS = ['form', 'word'];
const IPA_COLUMNS = ['ipa'];

function cell(record: WordlistRecord, names: readonly string[]): string {
  for (const [header, value] of Object.entries(record)) {
    if (names.includes(header.trim().toLowerCase())) return value.trim();
  }
  return '';
}

/** Which required columns the header is missing, so the caller can say so once. */
export function missingWordlistColumns(headers: readonly string[]): string[] {
  const present = new Set(headers.map((header) => header.trim().toLowerCase()));
  const missing: string[] = [];
  if (!CONCEPT_COLUMNS.some((name) => present.has(name))) missing.push('concept');
  if (!FORM_COLUMNS.some((name) => present.has(name))) missing.push('form');
  return missing;
}

function rejectionReason(
  conceptKey: string,
  form: string,
  conceptKeys: ReadonlySet<string>,
): string | null {
  if (!conceptKey) return 'No concept.';
  if (!conceptKeys.has(conceptKey)) return `Unknown concept "${conceptKey}".`;
  if (!form) return 'No form.';
  if (form.length > MAX_FORM_LENGTH) return `Form longer than ${MAX_FORM_LENGTH} characters.`;
  return null;
}

export function parseWordlist(
  records: readonly WordlistRecord[],
  conceptKeys: ReadonlySet<string>,
): ParsedWordlist {
  const entries: WordlistEntryInput[] = [];
  const rejected: RejectedWordlistRow[] = [];
  const seen = new Set<string>();
  let duplicates = 0;

  for (const [index, record] of records.entries()) {
    const row = index + 1;
    const conceptKey = cell(record, CONCEPT_COLUMNS).toLowerCase();
    const form = cell(record, FORM_COLUMNS).normalize('NFC');
    const ipa = cell(record, IPA_COLUMNS).normalize('NFC');
    const reason = rejectionReason(conceptKey, form, conceptKeys);
    if (reason) {
      rejected.push({ row, reason });
      continue;
    }

    const key = `${conceptKey}\u0000${form}`;
    if (seen.has(key)) {
      duplicates++;
      continue;
    }
    seen.add(key);
    entries.push({ conceptKey, form, ipa: ipa || null });
  }

  return { entries, rejected, duplicates };
}
