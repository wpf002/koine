/**
 * Server factory.
 *
 * Everything the process needs is built here and nothing is read from the
 * environment below this file, so a test can stand up the whole API with a
 * silent logger in one call and no global setup.
 */

import cors from '@fastify/cors';
import Fastify from 'fastify';
import type { FastifyInstance, FastifyServerOptions } from 'fastify';
import { registerErrorHandling } from './lib/errors.js';
import { donorRoutes } from './routes/donors.js';
import { elicitationRoutes } from './routes/elicitation.js';
import { healthRoutes } from './routes/health.js';
import { languageRoutes } from './routes/languages.js';
import { wordlistRoutes } from './routes/wordlist.js';

export interface BuildServerOptions {
  logger?: FastifyServerOptions['logger'];
  /** Browser origins allowed to call this API. */
  corsOrigins?: string[];
}

export async function buildServer(options: BuildServerOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? true,
    // Behind Railway's proxy the client address and protocol arrive in
    // X-Forwarded-*; without this every request logs the proxy's IP.
    trustProxy: true,
    // A monotonic id is easier to correlate in a log than a uuid, and it is
    // the only identifier a 500 response hands back to the client.
    genReqId: requestIdFactory(),
  });

  await app.register(cors, {
    origin: options.corsOrigins ?? defaultCorsOrigins(),
    methods: ['GET', 'POST', 'OPTIONS'],
  });

  registerErrorHandling(app);

  await app.register(healthRoutes);
  await app.register(languageRoutes);
  await app.register(donorRoutes);
  await app.register(elicitationRoutes);
  await app.register(wordlistRoutes);

  return app;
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
