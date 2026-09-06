/**
 * Client for the Python ML service (apps/ml).
 *
 * The service is optional, and that is the whole design constraint. Winnow is
 * meant to run in the field on a laptop with no GPU and often no network, so
 * every method here fails soft: a timeout, a refused connection, a 500 or a
 * response that does not match the contract all produce `null`, never an
 * exception into the request path. The semantic-drift check then finds no
 * scores and stays silent, and the run completes with the deterministic checks
 * alone — a shorter queue, not a failed one.
 */

import type { QeResponse } from '@koine/types';
import type { FastifyBaseLogger } from 'fastify';

/**
 * Per-request budget. A run is a foreground HTTP call, so the ML service is
 * not allowed to hold it open: five seconds is generous for a batch that the
 * service scores in well under a second, and short enough that a hung service
 * costs a run a few seconds per batch rather than minutes.
 */
const REQUEST_TIMEOUT_MS = 5_000;

/** Health probes answer a dashboard, so they get a much tighter budget. */
const HEALTH_TIMEOUT_MS = 2_000;

/**
 * koine-ml rejects batches larger than this at validation time (MAX_BATCH in
 * apps/ml/koine_ml/main.py). Chunking here keeps a 31k-verse project from
 * being bounced as a 422.
 */
const MAX_BATCH = 1_000;

export interface QePair {
  id: string;
  source: string;
  backTranslation: string;
}

export type MlStatus = 'up' | 'down' | 'disabled';

export class MlClient {
  private readonly baseUrl: string | null;
  private readonly log: FastifyBaseLogger;

  constructor(baseUrl: string | null | undefined, log: FastifyBaseLogger) {
    const trimmed = baseUrl?.trim();
    this.baseUrl = trimmed ? trimmed.replace(/\/+$/, '') : null;
    this.log = log;
  }

  /** False when ML_SERVICE_URL is unset — a deployment choice, not a failure. */
  get enabled(): boolean {
    return this.baseUrl !== null;
  }

  async status(): Promise<MlStatus> {
    if (this.baseUrl === null) return 'disabled';
    try {
      const response = await fetch(`${this.baseUrl}/health`, {
        signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
      });
      return response.ok ? 'up' : 'down';
    } catch {
      // Not logged: /health is polled, and a down service would fill the log
      // with the same line forever.
      return 'down';
    }
  }

  /**
   * Score source/back-translation pairs, returning verse id -> similarity.
   *
   * Returns null if the service is disabled, unreachable, or fails on any
   * batch. Partial results are deliberately discarded: the drift check
   * thresholds each verse against a fixed cut-off, so scoring two thirds of a
   * project would silently produce a queue whose composition depended on
   * where the network dropped. All or nothing is easier to reason about and
   * easier to explain to a reviewer.
   */
  async scorePairs(pairs: QePair[]): Promise<Map<string, number> | null> {
    if (this.baseUrl === null || pairs.length === 0) return null;

    const scores = new Map<string, number>();

    for (let offset = 0; offset < pairs.length; offset += MAX_BATCH) {
      const batch = pairs.slice(offset, offset + MAX_BATCH);
      const parsed = await this.postQe(batch);
      if (parsed === null) return null;
      for (const entry of parsed.scores) scores.set(entry.id, entry.score);
    }

    return scores;
  }

  private async postQe(pairs: QePair[]): Promise<QeResponse | null> {
    try {
      const response = await fetch(`${this.baseUrl}/v1/qe`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pairs }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!response.ok) {
        this.log.warn(
          { status: response.status, batchSize: pairs.length },
          'ML quality estimation returned a non-2xx response; continuing without semantic scores',
        );
        return null;
      }

      const body: unknown = await response.json();
      if (!isQeResponse(body)) {
        this.log.warn(
          { batchSize: pairs.length },
          'ML quality estimation returned an unexpected body; continuing without semantic scores',
        );
        return null;
      }

      return body;
    } catch (error) {
      this.log.warn(
        { err: error, batchSize: pairs.length, url: this.baseUrl },
        'ML quality estimation unreachable; continuing with deterministic checks only',
      );
      return null;
    }
  }
}

/**
 * Validated rather than trusted: the ML service is a separate deployment on
 * its own release cycle, and a shape mismatch should degrade this run, not
 * poison the findings table with NaN scores.
 */
function isQeResponse(value: unknown): value is QeResponse {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { model?: unknown; scores?: unknown };
  if (typeof candidate.model !== 'string' || !Array.isArray(candidate.scores)) return false;
  return candidate.scores.every((entry: unknown) => {
    if (typeof entry !== 'object' || entry === null) return false;
    const score = entry as { id?: unknown; score?: unknown };
    return typeof score.id === 'string' && typeof score.score === 'number' && Number.isFinite(score.score);
  });
}
