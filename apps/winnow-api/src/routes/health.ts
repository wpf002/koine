/**
 * Liveness, and an honest account of the two things this service depends on.
 *
 * The distinction that matters: the database being down is an outage, because
 * every route needs it; the ML service being down is a documented degradation,
 * because Winnow drops one check and keeps working. So a down database returns
 * 503 and takes the instance out of rotation, while a down ML service returns
 * 200 and merely says so.
 */

import { prisma } from '@koine/db';
import type { FastifyPluginAsync } from 'fastify';
import type { MlStatus } from '../lib/ml.js';

interface HealthResponse {
  status: 'ok' | 'degraded';
  db: 'up' | 'down';
  ml: MlStatus;
}

export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get('/health', async (request, reply) => {
    const [db, ml] = await Promise.all([probeDatabase(), app.ml.status()]);

    const body: HealthResponse = { status: db === 'up' ? 'ok' : 'degraded', db, ml };
    return reply.status(db === 'up' ? 200 : 503).send(body);
  });
};

async function probeDatabase(): Promise<'up' | 'down'> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return 'up';
  } catch {
    return 'down';
  }
}
