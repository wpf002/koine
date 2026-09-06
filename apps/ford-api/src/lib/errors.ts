/**
 * One error shape for the whole service.
 *
 * Every failure a client can see is an `ApiError` from @koine/types, so the
 * dashboard has exactly one branch to write. The three cases that matter are
 * kept distinct on purpose: a 400 tells the caller what to fix, a 404 tells
 * them the id is wrong, and a 500 tells them nothing except a request id —
 * because anything more specific about an unexpected failure is a stack trace,
 * and stack traces name file paths, query fragments and connection strings.
 *
 * This file is deliberately identical to apps/winnow-api/src/lib/errors.ts.
 * The two services share no runtime code by design — either can be deployed,
 * scaled or extracted on its own — and a shared HTTP package for eighty lines
 * would couple them for no benefit. If the shape changes, change both.
 */

import type { ApiError } from '@koine/types';
import type { FastifyError, FastifyInstance } from 'fastify';
import { ZodError, z } from 'zod';

/** An error that already knows what HTTP status it deserves. */
export class HttpError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

/** Unknown id. The message names the entity so the client can log something useful. */
export function notFound(entity: string, id: string): HttpError {
  return new HttpError(404, 'not_found', `${entity} "${id}" was not found.`);
}

/** A malformed value zod cannot describe on its own, e.g. an opaque cursor. */
export function badRequest(message: string, details?: unknown): HttpError {
  return new HttpError(400, 'bad_request', message, details);
}

/**
 * Prisma reports "record to update/delete does not exist" as P2025. Catching it
 * turns an unavoidable race (row deleted between read and write) into the same
 * 404 the client would have got a moment earlier, instead of a 500.
 */
export function isRecordNotFound(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2025'
  );
}

export function registerErrorHandling(app: FastifyInstance): void {
  app.setNotFoundHandler((request, reply) => {
    const body: ApiError = {
      error: 'not_found',
      message: `No route for ${request.method} ${request.url}.`,
    };
    void reply.status(404).send(body);
  });

  // Fastify types the handler's error as `unknown` by default; every error
  // that reaches here has been through its own error normalization, so
  // FastifyError is the accurate annotation.
  app.setErrorHandler<FastifyError>((error, request, reply) => {
    if (error instanceof ZodError) {
      const body: ApiError = {
        error: 'validation_error',
        message: 'The request failed validation.',
        details: z.flattenError(error),
      };
      void reply.status(400).send(body);
      return;
    }

    if (error instanceof HttpError) {
      const body: ApiError = {
        error: error.code,
        message: error.message,
        ...(error.details === undefined ? {} : { details: error.details }),
      };
      void reply.status(error.statusCode).send(body);
      return;
    }

    // Fastify's own 4xx: malformed JSON body, unsupported media type, payload
    // too large. These describe the caller's request, not our internals, so
    // the message is safe to pass through.
    const status = error.statusCode ?? 500;
    if (status >= 400 && status < 500) {
      const body: ApiError = { error: error.code ?? 'bad_request', message: error.message };
      void reply.status(status).send(body);
      return;
    }

    request.log.error({ err: error, reqId: request.id }, 'unhandled error');
    const body: ApiError = {
      error: 'internal_error',
      message: 'An unexpected error occurred.',
      details: { requestId: request.id },
    };
    void reply.status(500).send(body);
  });
}
