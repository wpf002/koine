/**
 * Shared contracts between the Koine services.
 *
 * These types are the seam between the core engines (pure functions), the
 * Fastify APIs, and the web dashboard. Nothing here imports Prisma, so the
 * engines can be tested and reused without a database.
 */

import { z } from 'zod';

// ---------------------------------------------------------------------------
// Scripture references
// ---------------------------------------------------------------------------

export const VerseRefSchema = z.object({
  /** USFM 3-letter book id, e.g. "MAT" */
  book: z.string().length(3),
  chapter: z.number().int().positive(),
  verse: z.number().int().positive(),
});
export type VerseRef = z.infer<typeof VerseRefSchema>;

// ---------------------------------------------------------------------------
// Winnow
// ---------------------------------------------------------------------------

export const CHECK_TYPES = [
  'TERM_INCONSISTENCY',
  'TERM_REJECTED',
  'PARALLEL_PASSAGE_MISMATCH',
  'STRUCTURAL_OMISSION',
  'STRUCTURAL_ADDITION',
  'UNTRANSLATED',
  'ENCODING',
  'SEMANTIC_DRIFT',
  'REVISION_SWAP',
] as const;
export type CheckType = (typeof CHECK_TYPES)[number];

export const SEVERITIES = ['LOW', 'MEDIUM', 'HIGH'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const FINDING_STATUSES = ['OPEN', 'REVIEWED', 'DISMISSED', 'FIXED'] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

/** A verse as the check engine sees it. Database-free. */
export interface VerseRecord {
  id: string;
  ref: string;
  book: string;
  chapter: number;
  verse: number;
  ordinal: number;
  source: string;
  draft: string | null;
  backTrans: string | null;
  /** The team's revised text, for verses a revision has reached. */
  revision?: string | null;
}

/** A key term and its approved renderings for one project. */
export interface TermRecord {
  sourceLemma: string;
  gloss: string | null;
  approved: string[];
  rejected: string[];
}

/** One thing worth a reviewer's attention. */
export interface CheckFinding {
  verseId: string;
  ref: string;
  checkType: CheckType;
  severity: Severity;
  /** Priority in 0..1. The queue is ordered by this, descending. */
  score: number;
  message: string;
  evidence: Record<string, unknown>;
}

export interface CheckContext {
  verses: VerseRecord[];
  terms: TermRecord[];
  /** Optional semantic scores keyed by verse id, 0..1 where 1 is best. */
  semanticScores?: Map<string, number>;
}

/** A check is a pure function from context to findings. */
export interface Check {
  type: CheckType;
  /** Human-readable name shown in the run summary. */
  label: string;
  /** True when this check needs the ML service to produce useful output. */
  requiresMl: boolean;
  run(ctx: CheckContext): CheckFinding[];
}

export const RunRequestSchema = z.object({
  checks: z.array(z.enum(CHECK_TYPES)).optional(),
});
export type RunRequest = z.infer<typeof RunRequestSchema>;

export const QueueQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(50),
  cursor: z.string().optional(),
  status: z.enum(FINDING_STATUSES).optional(),
  checkType: z.enum(CHECK_TYPES).optional(),
  minScore: z.coerce.number().min(0).max(1).optional(),
});
export type QueueQuery = z.infer<typeof QueueQuerySchema>;

export const ReviewFindingSchema = z.object({
  status: z.enum(FINDING_STATUSES),
  note: z.string().max(2000).optional(),
});
export type ReviewFinding = z.infer<typeof ReviewFindingSchema>;

// ---------------------------------------------------------------------------
// Ford
// ---------------------------------------------------------------------------

export const SCRIPTURE_STATUSES = ['NONE', 'PORTIONS', 'NEW_TESTAMENT', 'FULL_BIBLE'] as const;
export type ScriptureStatus = (typeof SCRIPTURE_STATUSES)[number];

/** A language as the ranking engine sees it. Database-free. */
export interface LanguageRecord {
  id: string;
  iso: string;
  name: string;
  family: string | null;
  /** Glottolog classification path, root first. */
  ancestry: string[];
  script: string | null;
  latitude: number | null;
  longitude: number | null;
  scriptureStatus: ScriptureStatus;
  scriptureSource: string | null;
}

/** One concept form in one language, used for lexical distance. */
export interface WordlistItem {
  conceptKey: string;
  form: string;
  ipa: string | null;
}

export interface DonorComponents {
  /** 0..1, where 1 means the two languages sit adjacent in the tree. */
  treeProximity: number;
  /** 0..1 mean normalized similarity over shared wordlist concepts. */
  lexicalSimilarity: number;
  /** 1 when scripts match, 0.5 when one is unknown, 0 otherwise. */
  scriptMatch: number;
  /** 0..1 from the donor's scripture completeness. No text means no donor. */
  scriptureWeight: number;
  /** 0..1 from great-circle distance, or 0.5 when coordinates are missing. */
  geoProximity: number;
  /** How many concepts both languages had forms for. */
  sharedConcepts: number;
}

export interface DonorRanking {
  donorIso: string;
  donorName: string;
  score: number;
  components: DonorComponents;
  evidenceCount: number;
  /** Plain-language reason, so a field team can sanity-check the number. */
  rationale: string;
}

export const DonorQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(10),
  minScore: z.coerce.number().min(0).max(1).optional(),
});
export type DonorQuery = z.infer<typeof DonorQuerySchema>;

export const ElicitationQuerySchema = z.object({
  budget: z.coerce.number().int().min(10).max(5000).default(200),
});
export type ElicitationQuery = z.infer<typeof ElicitationQuerySchema>;

export interface ElicitationItem {
  rank: number;
  conceptKey: string;
  gloss: string;
  domain: string | null;
  /** Corpus tokens this concept is expected to unlock, marginal to earlier picks. */
  marginalCoverage: number;
  /** Running share of source-corpus tokens covered after this item. */
  cumulativeCoverage: number;
  keyTerm: boolean;
  /** Verses that cross the readability threshold because of this item. */
  newlyReadableVerses: number;
}

// ---------------------------------------------------------------------------
// ML service contracts
// ---------------------------------------------------------------------------

export interface QeRequest {
  pairs: Array<{ id: string; source: string; backTranslation: string }>;
}

export interface QeResponse {
  model: string;
  scores: Array<{ id: string; score: number }>;
}

// ---------------------------------------------------------------------------
// HTTP envelope
// ---------------------------------------------------------------------------

export interface ApiError {
  error: string;
  message: string;
  details?: unknown;
}

export interface Paginated<T> {
  items: T[];
  nextCursor: string | null;
  total: number;
}
