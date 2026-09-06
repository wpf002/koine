/**
 * Prisma client singleton.
 *
 * Both APIs import from here so the connection pool is shared per process and
 * hot reload in development does not open a new pool on every file change.
 *
 * Prisma 7 connects through a driver adapter rather than reading `url` from
 * schema.prisma, so the connection string is wired here explicitly. The CLI
 * reads the same variable from prisma.config.ts.
 */

import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

declare global {
  // eslint-disable-next-line no-var
  var __koinePrisma: PrismaClient | undefined;
}

const connectionString = process.env['DATABASE_URL'];
if (!connectionString) {
  throw new Error(
    'DATABASE_URL is not set. Copy .env.example to .env and point it at your Postgres instance.',
  );
}

// Query logging is opt-in: at 31k verses a run generates enough statements to
// make an unfiltered log useless.
const log: ('query' | 'warn' | 'error')[] =
  process.env['LOG_LEVEL'] === 'debug' ? ['query', 'warn', 'error'] : ['warn', 'error'];

function createClient(): PrismaClient {
  const adapter = new PrismaPg({ connectionString });
  return new PrismaClient({ adapter, log });
}

export const prisma: PrismaClient = globalThis.__koinePrisma ?? createClient();

if (process.env['NODE_ENV'] !== 'production') {
  globalThis.__koinePrisma = prisma;
}

export * from '@prisma/client';
