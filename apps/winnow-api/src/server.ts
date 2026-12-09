/**
 * Server factory.
 *
 * Everything the process needs is built here and nothing is read from the
 * environment below this file, so a test can stand up the whole API with a
 * silent logger and no ML service in one call and no global setup.
 */

import cors from '@fastify/cors';
import type { FetchOptions } from '@koine/corpus';
import Fastify from 'fastify';
import type { FastifyInstance, FastifyServerOptions } from 'fastify';
import { CorpusClient } from './lib/corpus.js';
import { registerErrorHandling } from './lib/errors.js';
import { MlClient } from './lib/ml.js';
import { ebibleRoutes } from './routes/ebible.js';
import { exportRoutes } from './routes/export.js';
import { findingRoutes } from './routes/findings.js';
import { healthRoutes } from './routes/health.js';
import { mapRoutes } from './routes/map.js';
import { projectRoutes } from './routes/projects.js';
import { queueRoutes } from './routes/queue.js';
import { runRoutes } from './routes/runs.js';
import { statsRoutes } from './routes/stats.js';

declare module 'fastify' {
  interface FastifyInstance {
    ml: MlClient;
    corpus: CorpusClient;
  }
}

export interface BuildServerOptions {
  logger?: FastifyServerOptions['logger'];
  /** Browser origins allowed to call this API. */
  corsOrigins?: string[];
  /** Base URL of the Python ML service, or null to run deterministic-only. */
  mlServiceUrl?: string | null;
  /** eBible fetch settings. Tests pass a stub `fetchImpl` and `cache: 'bypass'`. */
  corpus?: FetchOptions;
}

export async function buildServer(options: BuildServerOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? true,
    // Behind Railway's proxy the client address and protocol arrive in
    // X-Forwarded-*; without this every request logs the proxy's IP.
    trustProxy: true,
    // Fastify's default is a random uuid per request. A monotonic id is
    // easier to correlate in a log, and it is the only identifier a 500
    // response hands back to the client.
    genReqId: requestIdFactory(),
  });

  await app.register(cors, {
    origin: options.corsOrigins ?? defaultCorsOrigins(),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'OPTIONS'],
  });

  registerErrorHandling(app);

  // Decorated rather than imported by the routes so a test can substitute a
  // client pointed at a stub, or none at all.
  app.decorate('ml', new MlClient(resolveMlUrl(options), app.log));
  app.decorate('corpus', new CorpusClient(options.corpus ?? {}));

  await app.register(healthRoutes);
  await app.register(projectRoutes);
  await app.register(runRoutes);
  await app.register(queueRoutes);
  await app.register(findingRoutes);
  await app.register(statsRoutes);
  await app.register(mapRoutes);
  await app.register(ebibleRoutes);
  await app.register(exportRoutes);

  return app;
}

/**
 * `undefined` means "read the environment"; an explicit `null` means "there is
 * no ML service", which a test needs to be able to say.
 */
function resolveMlUrl(options: BuildServerOptions): string | null {
  if (options.mlServiceUrl !== undefined) return options.mlServiceUrl;
  return process.env['ML_SERVICE_URL'] ?? null;
}

function defaultCorsOrigins(): string[] {
  const configured = process.env['WEB_ORIGIN'] ?? process.env['NEXT_PUBLIC_WEB_URL'];
  if (configured) {
    return configured
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0);
  }
  return ['http://localhost:3000'];
}

/**
 * Development logging goes through pino-pretty; production does not.
 *
 * pino-pretty is a devDependency and will not be installed in a production
 * image, so configuring the transport unconditionally would crash the process
 * at boot in exactly the environment where it matters. Structured JSON is also
 * what a log aggregator wants.
 */
export function defaultLoggerOptions(): FastifyServerOptions['logger'] {
  const level = process.env['LOG_LEVEL'] ?? 'info';
  if (process.env['NODE_ENV'] === 'production') return { level };

  return {
    level,
    transport: {
      target: 'pino-pretty',
      options: { translateTime: 'HH:MM:ss Z', ignore: 'pid,hostname' },
    },
  };
}

function requestIdFactory(): () => string {
  let counter = 0;
  return () => `req-${(++counter).toString(36)}`;
}
