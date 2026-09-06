/**
 * Liveness. Ford has one dependency and it is not optional: every route reads
 * the database, so a down database is an outage and the instance should be
 * taken out of rotation rather than answer 200 with an empty list.
 */

import { prisma } from '@koine/db';
import type { FastifyPluginAsync } from 'fastify';

export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get('/health', async (request, reply) => {
    const db = await probeDatabase();
    return reply
      .status(db === 'up' ? 200 : 503)
      .send({ status: db === 'up' ? 'ok' : 'degraded', db });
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
