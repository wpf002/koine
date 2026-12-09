/**
 * Response shapes the HTTP surface exposes that @koine/types does not model.
 *
 * @koine/types describes the *engine* contracts: a CheckFinding is what a
 * pure check returns, with no id, status, or verse attached. What the API
 * serves is that value after it has been through Prisma — it has an id, a
 * review status, and the verse joined on. Those wider shapes belong here, not
 * in the shared package, because only the dashboard consumes them.
 *
 * Fields the APIs may or may not send yet are optional and read defensively.
 * The alternative — assuming a shape that does not exist — turns a missing
 * field into a blank screen instead of a missing line.
 */

import type {
  CheckType,
  DonorRanking,
  ElicitationItem,
  FindingStatus,
  ScriptureStatus,
  Severity,
} from '@koine/types';

// ---------------------------------------------------------------------------
// Winnow
// ---------------------------------------------------------------------------

/** The verse a finding points at, as joined onto the finding row. */
export interface QueueVerse {
  id: string;
  ref: string;
  book: string;
  chapter: number;
  verse: number;
  ordinal: number;
  source: string;
  draft: string | null;
  backTrans: string | null;
}

/** A persisted finding as the queue route serves it. */
export interface QueueFinding {
  id: string;
  runId: string;
  verseId: string;
  checkType: CheckType;
  severity: Severity;
  score: number;
  message: string;
  evidence: Record<string, unknown>;
  status: FindingStatus;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  verse: QueueVerse;
}

/**
 * The wire form, before normalization.
 *
 * The verse may arrive nested under `verse` or flattened onto the finding
 * (a `select` that spreads the join is an equally reasonable implementation).
 * `normalizeFinding` accepts either so the UI only ever deals with one shape.
 */
export interface RawQueueFinding extends Partial<Omit<QueueFinding, 'verse'>> {
  id: string;
  verse?: Partial<QueueVerse> | null;
  ref?: string;
  source?: string;
  draft?: string | null;
  backTrans?: string | null;
  book?: string;
  chapter?: number;
  verseNumber?: number;
  ordinal?: number;
}

export type RunStatus = 'RUNNING' | 'COMPLETE' | 'FAILED';

/** The latest run as GET /v1/projects embeds it. */
export interface RunSummary {
  id: string;
  status: RunStatus;
  checksRun: string[];
  verseCount: number;
  findingCount: number;
  openCount: number;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

interface TargetLanguage {
  iso: string;
  name: string;
  scriptureStatus: ScriptureStatus;
}

/** GET /v1/projects item. */
export interface ProjectSummary {
  id: string;
  name: string;
  sourceLabel: string;
  /** eBible corpus ids, when the project came from the corpus. */
  sourceTranslationId: string | null;
  draftTranslationId: string | null;
  /** The Ford donor the source Bible was picked from. */
  donorLang: { iso: string; name: string } | null;
  targetLang: TargetLanguage;
  verseCount: number;
  termCount: number;
  latestRun: RunSummary | null;
  createdAt: string;
  updatedAt: string;
}

/** GET /v1/projects/:id */
export interface ProjectDetail {
  id: string;
  name: string;
  sourceLabel: string;
  /** eBible corpus ids, when the project came from the corpus. */
  sourceTranslationId: string | null;
  draftTranslationId: string | null;
  /** The Ford donor the source Bible was picked from. */
  donorLang: { iso: string; name: string } | null;
  targetLang: TargetLanguage & {
    autonym: string | null;
    family: string | null;
    script: string | null;
    country: string | null;
  };
  verseCount: number;
  draftedCount: number;
  backTranslatedCount: number;
  termCount: number;
  terms: Array<{
    id: string;
    sourceLemma: string;
    gloss: string | null;
    approved: string[];
    rejected: string[];
  }>;
}

/** GET /v1/projects/:id/stats */
export interface ProjectStats {
  runId: string | null;
  runStartedAt?: string;
  runFinishedAt?: string | null;
  verseCount?: number;
  totalFindings: number;
  byCheckType: Array<{ checkType: CheckType; count: number }>;
  bySeverity: Array<{ severity: Severity; count: number }>;
  byStatus: Array<{ status: FindingStatus; count: number }>;
  /**
   * How many verses, read from the top of the ranked queue, account for 80%
   * of the total priority weight. The point where returns fall off.
   */
  versesToReview80: number;
  /** Reviewer verdicts against queue order; see winnow-core verdicts.ts. */
  humanPrecision?: HumanPrecisionResult;
}

export interface PrecisionTally {
  judged: number;
  worth: number;
  precision: number | null;
}

export interface HumanPrecisionResult extends PrecisionTally {
  atDepth: Array<PrecisionTally & { depth: number; complete: boolean }>;
  byCheckType: Array<PrecisionTally & { checkType: CheckType }>;
  goal: number;
}

/** GET /v1/projects/:id/verses item: one verse, all its findings combined. */
export interface VerseRollup {
  verseId: string;
  ref: string;
  confidence: number;
  checkTypes: CheckType[];
  topMessage: string;
}

/** GET /v1/projects/:id/map */
export interface ProjectMap {
  runId: string | null;
  books: Array<{ book: string; chapters: Array<{ chapter: number; verses: number }> }>;
  flagged: Array<{
    verseId: string;
    ref: string;
    book: string;
    chapter: number;
    verse: number;
    confidence: number;
    checkTypes: CheckType[];
    open: boolean;
  }>;
}

/** GET /v1/corpus/translations item: the fullest eBible text for a language. */
export interface CorpusTranslation {
  iso: string;
  id: string;
  title: string;
  verseCount: number;
}

/** POST /v1/projects response. */
export interface ImportResult {
  id: string;
  verseCount: number;
  draftedCount: number;
  draftOnly: number;
  warnings: string[];
}

// ---------------------------------------------------------------------------
// Ford
// ---------------------------------------------------------------------------

export interface LanguageSummary {
  id: string;
  iso: string;
  name: string;
  autonym?: string | null;
  family: string | null;
  ancestry?: string[];
  script: string | null;
  region?: string | null;
  country?: string | null;
  latitude: number | null;
  longitude: number | null;
  speakers?: number | null;
  scriptureStatus: ScriptureStatus;
  scriptureSource: string | null;
  /** Concepts with at least one wordlist form; detail route only. */
  wordlistConceptCount?: number;
}

/** POST /v1/languages/:iso/wordlist */
export interface WordlistImportResponse {
  languageIso: string;
  imported: number;
  alreadyPresent: number;
  duplicates: number;
  rejectedCount: number;
  rejected: Array<{ row: number; reason: string }>;
  donorsCached: number;
}

/** POST /v1/projects/:id/verdicts */
export interface VerdictImportResponse {
  applied: number;
  unchanged: number;
  blank: number;
  rejectedCount: number;
  rejected: Array<{ row: number; reason: string }>;
  updated: Array<Pick<QueueFinding, 'id' | 'status' | 'reviewNote' | 'reviewedAt'>>;
}

/** GET /v1/languages/:iso/donors */
export interface DonorsResponse {
  target?: LanguageSummary | null;
  donors?: DonorRanking[];
  items?: DonorRanking[];
  /** When the ranking was last recomputed, if the route reports it. */
  computedAt?: string | null;
}

/**
 * GET /v1/languages/:iso/elicitation
 *
 * `basis` matters enough to surface prominently: 'corpus-index' means coverage
 * and verse counts were measured against a verse-by-verse concept index over a
 * real source Bible, 'frequency-approximation' means they were estimated from
 * stored concept frequencies. The second is still useful for ordering but its
 * verse counts are not measurements, and a field team planning against them
 * deserves to know which they are looking at.
 */
export type ElicitationBasis = 'corpus-index' | 'frequency-approximation';

/** Measured plans add the number of source verses each concept appears in. */
export interface MeasuredElicitationItem extends ElicitationItem {
  verseCount?: number;
}

export interface ElicitationResponse {
  items?: MeasuredElicitationItem[];
  readableVerses?: number;
  totalVerses?: number;
  tokenCoverage?: number;
  basis?: ElicitationBasis | string;
  source?: { translationId: string; builtAt: string };
  budget?: number;
}

// ---------------------------------------------------------------------------
// Normalization
// ---------------------------------------------------------------------------

const FALLBACK_VERSE: QueueVerse = {
  id: '',
  ref: '—',
  book: '',
  chapter: 0,
  verse: 0,
  ordinal: 0,
  source: '',
  draft: null,
  backTrans: null,
};

/** Read `nextCursor` off a Paginated envelope without assuming one. */
export function readCursor(payload: unknown): string | null {
  if (typeof payload === 'object' && payload !== null) {
    const value = (payload as { nextCursor?: unknown }).nextCursor;
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return null;
}

/**
 * Read `total` off a Paginated envelope.
 *
 * Returns null rather than 0 when absent: the total is the denominator of the
 * progress readout, and defaulting it to zero would silently claim the queue
 * is empty.
 */
export function readTotal(payload: unknown): number | null {
  if (typeof payload === 'object' && payload !== null) {
    const value = (payload as { total?: unknown }).total;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return null;
}

/** Fold either wire shape into the single QueueFinding the UI renders. */
export function normalizeFinding(raw: RawQueueFinding): QueueFinding {
  const nested = raw.verse ?? {};
  const verse: QueueVerse = {
    ...FALLBACK_VERSE,
    ...nested,
    id: nested.id ?? raw.verseId ?? '',
    ref: nested.ref ?? raw.ref ?? FALLBACK_VERSE.ref,
    book: nested.book ?? raw.book ?? '',
    chapter: nested.chapter ?? raw.chapter ?? 0,
    verse: nested.verse ?? raw.verseNumber ?? 0,
    ordinal: nested.ordinal ?? raw.ordinal ?? 0,
    source: nested.source ?? raw.source ?? '',
    draft: nested.draft ?? raw.draft ?? null,
    backTrans: nested.backTrans ?? raw.backTrans ?? null,
  };

  return {
    id: raw.id,
    runId: raw.runId ?? '',
    verseId: raw.verseId ?? verse.id,
    checkType: raw.checkType ?? 'SEMANTIC_DRIFT',
    severity: raw.severity ?? 'LOW',
    score: typeof raw.score === 'number' ? raw.score : 0,
    message: raw.message ?? '',
    evidence: raw.evidence ?? {},
    status: raw.status ?? 'OPEN',
    reviewedAt: raw.reviewedAt ?? null,
    reviewNote: raw.reviewNote ?? null,
    createdAt: raw.createdAt ?? '',
    verse,
  };
}
