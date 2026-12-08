/**
 * Domain vocabulary for display.
 *
 * The enums carry names that are precise for the engine and opaque to a
 * reader ("STRUCTURAL_OMISSION"). A consultant should never have to learn the
 * database's vocabulary to use the queue, so every enum gets a short label and
 * a one-line explanation of what the check actually claims.
 */

import type { CheckType, FindingStatus, ScriptureStatus, Severity } from '@koine/types';

export interface CheckMeta {
  label: string;
  /** What a finding of this type is asserting, in one sentence. */
  blurb: string;
  /** Short form for the badge, where horizontal room is scarce. */
  short: string;
}

export const CHECK_META: Record<CheckType, CheckMeta> = {
  TERM_INCONSISTENCY: {
    label: 'Key term consistency',
    short: 'Term',
    blurb:
      'The source uses a key term here, but the draft contains none of the renderings this project approved.',
  },
  TERM_REJECTED: {
    label: 'Rejected rendering',
    short: 'Rejected',
    blurb: 'The draft uses a rendering the team explicitly ruled out for this term.',
  },
  PARALLEL_PASSAGE_MISMATCH: {
    label: 'Parallel passage divergence',
    short: 'Parallel',
    blurb:
      'The source says nearly the same thing in two places, but the two drafts have drifted apart.',
  },
  STRUCTURAL_OMISSION: {
    label: 'Possible omission',
    short: 'Omission',
    blurb:
      'The draft is much shorter, relative to its source, than this project’s own typical ratio.',
  },
  STRUCTURAL_ADDITION: {
    label: 'Possible addition',
    short: 'Addition',
    blurb:
      'The draft is much longer, relative to its source, than this project’s own typical ratio.',
  },
  UNTRANSLATED: {
    label: 'Untranslated draft',
    short: 'Untranslated',
    blurb: 'The draft still appears to be the source text.',
  },
  ENCODING: {
    label: 'Character encoding',
    short: 'Encoding',
    blurb: 'The draft contains corrupt or unexpected characters.',
  },
  SEMANTIC_DRIFT: {
    label: 'Semantic drift',
    short: 'Drift',
    blurb: 'The back-translation diverges in meaning from the source.',
  },
  REVISION_SWAP: {
    label: 'Revision swap',
    short: 'Swap',
    blurb: 'Revised verses replaced this word, and these unrevised verses still use it.',
  },
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  HIGH: 'High',
  MEDIUM: 'Medium',
  LOW: 'Low',
};

export const STATUS_LABEL: Record<FindingStatus, string> = {
  OPEN: 'Open',
  REVIEWED: 'Worth Reading',
  DISMISSED: 'Not Worth It',
  FIXED: 'Fixed',
};

export const SCRIPTURE_LABEL: Record<ScriptureStatus, string> = {
  NONE: 'No scripture',
  PORTIONS: 'Portions',
  NEW_TESTAMENT: 'New Testament',
  FULL_BIBLE: 'Full Bible',
};

export const COMPONENT_LABEL = {
  treeProximity: 'Tree',
  lexicalSimilarity: 'Lexical',
  scriptMatch: 'Script',
  scriptureWeight: 'Scripture',
  geoProximity: 'Geography',
} as const;

export type ComponentKey = keyof typeof COMPONENT_LABEL;

/** Why each component moves the score, shown on hover and to screen readers. */
export const COMPONENT_BLURB: Record<ComponentKey, string> = {
  treeProximity: 'How much of the two classification paths is shared, root first.',
  lexicalSimilarity: 'Mean similarity over the concepts both wordlists cover.',
  scriptMatch: 'Same writing system, so the existing text can be reused directly.',
  scriptureWeight: 'How complete the donor’s own scripture is. Nothing to adapt scores zero.',
  geoProximity: 'Great-circle distance, a proxy for contact and shared borrowing.',
};

/**
 * Mirrors DEFAULT_WEIGHTS in @koine/ford-core.
 *
 * Duplicated rather than imported so the dashboard does not take a dependency
 * on the engine package purely to print five labels. The tradeoff is that
 * these must be changed together — which is why the weights are shown to the
 * user at all: a breakdown whose weights are invisible is not a breakdown.
 */
export const COMPONENT_WEIGHT: Record<ComponentKey, number> = {
  lexicalSimilarity: 0.4,
  treeProximity: 0.25,
  scriptureWeight: 0.2,
  scriptMatch: 0.1,
  geoProximity: 0.05,
};

/** Below this many shared concepts Ford shrinks the lexical term toward tree. */
export const THIN_EVIDENCE_THRESHOLD = 20;

/** The order the breakdown is always drawn in, heaviest weight first. */
export const COMPONENT_ORDER: ComponentKey[] = [
  'lexicalSimilarity',
  'treeProximity',
  'scriptureWeight',
  'scriptMatch',
  'geoProximity',
];

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

/** Scores are 0..1 everywhere in this codebase; humans read them as percents. */
export function percent(value: number, digits = 0): string {
  return `${(value * 100).toFixed(digits)}%`;
}

/** Two decimals, tabular. Used where the raw 0..1 score is the useful form. */
export function score(value: number): string {
  return value.toFixed(2);
}

export function compactNumber(value: number): string {
  return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(
    value,
  );
}

export function integer(value: number): string {
  return new Intl.NumberFormat('en').format(value);
}

/**
 * Absolute date plus a relative hint. Timestamps here mark runs, and "3 hours
 * ago" answers the actual question ("is this queue stale?") faster than a
 * formatted date does.
 */
/** "3 rejected (row 2: No form.)": the count, and the first reason so the file can be fixed. */
export function rejectionNote(
  count: number,
  rejected: ReadonlyArray<{ row: number; reason: string }>,
): string {
  const first = rejected[0];
  return `${count} rejected${first ? ` (row ${first.row}: ${first.reason})` : ''}`;
}

export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'unknown';

  const absolute = new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
  return `${absolute} (${relativeTime(date)})`;
}

/** "3 hours ago" alone, for rows where the absolute date is noise. */
export function relativeTime(date: Date): string {
  const minutes = Math.round((date.getTime() - Date.now()) / 60_000);
  const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (Math.abs(minutes) < 60) return relative.format(minutes, 'minute');
  if (Math.abs(minutes) < 60 * 24) return relative.format(Math.round(minutes / 60), 'hour');
  return relative.format(Math.round(minutes / (60 * 24)), 'day');
}

// ---------------------------------------------------------------------------
// Evidence readers
// ---------------------------------------------------------------------------

/*
 * Evidence is `Record<string, unknown>` by contract — each check writes its
 * own keys. These readers narrow one key at a time so a check whose evidence
 * is missing or malformed renders a gap, never a crash.
 */

export function evNumber(evidence: Record<string, unknown>, key: string): number | null {
  const value = evidence[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function evString(evidence: Record<string, unknown>, key: string): string | null {
  const value = evidence[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function evBoolean(evidence: Record<string, unknown>, key: string): boolean | null {
  const value = evidence[key];
  return typeof value === 'boolean' ? value : null;
}

export function evStringArray(evidence: Record<string, unknown>, key: string): string[] {
  const value = evidence[key];
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

/** Grouped term evidence lists the verses that miss as `{ verseId, ref }` records. */
export function evVerseRefs(evidence: Record<string, unknown>, key: string): string[] {
  const value = evidence[key];
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) =>
    typeof item === 'object' && item !== null && typeof (item as { ref?: unknown }).ref === 'string'
      ? [(item as { ref: string }).ref]
      : [],
  );
}

/** Encoding evidence is a list of `{ kind, ... }` records. */
export function evIssueKinds(evidence: Record<string, unknown>, key: string): string[] {
  const value = evidence[key];
  if (!Array.isArray(value)) return [];
  return value
    .map((item) =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as { kind?: unknown }).kind === 'string'
        ? (item as { kind: string }).kind
        : null,
    )
    .filter((kind): kind is string => kind !== null);
}

const ENCODING_KIND_LABEL: Record<string, string> = {
  'replacement-character': 'U+FFFD replacement character — text was decoded with the wrong codec',
  'control-character': 'Control character in running text',
  'byte-order-mark': 'Byte-order mark embedded mid-string',
  'mixed-script': 'Mixed scripts within one word',
};

export function encodingKindLabel(kind: string): string {
  return ENCODING_KIND_LABEL[kind] ?? kind;
}
