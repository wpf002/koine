/**
 * The single seam between this dashboard and the two Fastify services.
 *
 * Everything here returns a result union rather than throwing. A dashboard
 * whose whole job is to show the state of two independent services must be
 * able to render "Ford is down" as a normal, calm outcome — not as an
 * exception that takes the page with it. Throwing would push every caller
 * into a try/catch and make the good path harder to read than the bad one.
 */

import type { ApiError } from '@koine/types';

export type ServiceId = 'winnow' | 'ford';

export interface ServiceDescriptor {
  id: ServiceId;
  /** Shown to a human, e.g. in "Winnow API is not responding". */
  label: string;
  baseUrl: string;
  /** The exact command that starts it, printed in the error state. */
  startCommand: string;
}

/**
 * Base URLs are read through NEXT_PUBLIC_ so the same helper works in a server
 * component and in the browser (the review queue PATCHes findings directly).
 * Next inlines these at build time for client bundles, so they must be read as
 * full literal property accesses, never `process.env[key]`.
 */
export const WINNOW: ServiceDescriptor = {
  id: 'winnow',
  label: 'Projects service',
  baseUrl: process.env.NEXT_PUBLIC_WINNOW_API_URL ?? 'http://localhost:3001',
  startCommand: 'pnpm --filter @koine/winnow-api dev',
};

export const FORD: ServiceDescriptor = {
  id: 'ford',
  label: 'Languages service',
  baseUrl: process.env.NEXT_PUBLIC_FORD_API_URL ?? 'http://localhost:3002',
  startCommand: 'pnpm --filter @koine/ford-api dev',
};

export type ProblemKind =
  /** DNS/connection refused/timeout. Almost always "the service isn't running". */
  | 'unreachable'
  /** The service answered, but with an error status. */
  | 'http'
  /** The service answered 2xx with something that was not the expected JSON. */
  | 'malformed';

export interface ServiceProblem {
  kind: ProblemKind;
  service: ServiceDescriptor;
  /** Present only for `http`. */
  status?: number;
  /** One sentence, safe to render directly. */
  message: string;
  /** The path that failed, for the "what was requested" line. */
  path: string;
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; problem: ServiceProblem };

function isApiError(value: unknown): value is ApiError {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { message?: unknown }).message === 'string'
  );
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH';
  body?: unknown;
  /** Passed straight to fetch; server components use 'no-store'. */
  cache?: RequestCache;
  signal?: AbortSignal;
}

/**
 * Perform one request and normalize every outcome into ApiResult.
 *
 * `cache: 'no-store'` is the default on purpose. Every screen here shows
 * mutable review state, and a stale queue is worse than a slow one.
 */
export async function request<T>(
  service: ServiceDescriptor,
  path: string,
  options: RequestOptions = {},
): Promise<ApiResult<T>> {
  const url = `${service.baseUrl.replace(/\/$/, '')}${path}`;
  const method = options.method ?? 'GET';

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        accept: 'application/json',
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      cache: options.cache ?? 'no-store',
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch (error) {
    // fetch only rejects for transport-level failures, which in practice means
    // the service is not listening. Report that, not the raw TypeError.
    return {
      ok: false,
      problem: {
        kind: 'unreachable',
        service,
        path,
        message:
          error instanceof Error && error.name === 'AbortError'
            ? 'The request was cancelled before the service answered.'
            : `Could not reach ${service.label} at ${service.baseUrl}.`,
      },
    };
  }

  if (!response.ok) {
    let message = `${service.label} responded with ${response.status} ${response.statusText}.`;
    try {
      const payload: unknown = await response.json();
      if (isApiError(payload)) message = payload.message;
    } catch {
      // A non-JSON error body is not itself interesting; the status line is.
    }
    return {
      ok: false,
      problem: { kind: 'http', service, path, status: response.status, message },
    };
  }

  // 204 and other empty successes are valid for POST/PATCH.
  if (response.status === 204 || response.headers.get('content-length') === '0') {
    return { ok: true, data: undefined as T };
  }

  try {
    return { ok: true, data: (await response.json()) as T };
  } catch {
    return {
      ok: false,
      problem: {
        kind: 'malformed',
        service,
        path,
        message: `${service.label} returned a response that was not valid JSON.`,
      },
    };
  }
}

/**
 * Collapse the several plausible list envelopes into a plain array.
 *
 * The APIs are being written in parallel with this dashboard, and a list route
 * may return a bare array, a Paginated<T>, or a {data: []} wrapper. Tolerating
 * all three here costs a few lines and keeps that uncertainty from leaking
 * into every page.
 */
export function toList<T>(payload: unknown): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (typeof payload === 'object' && payload !== null) {
    const record = payload as Record<string, unknown>;
    if (Array.isArray(record.items)) return record.items as T[];
    if (Array.isArray(record.data)) return record.data as T[];
  }
  return [];
}

/** Build a querystring, dropping undefined/empty values so URLs stay clean. */
export function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue;
    search.set(key, String(value));
  }
  const serialized = search.toString();
  return serialized ? `?${serialized}` : '';
}
