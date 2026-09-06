/**
 * Prisma CLI configuration.
 *
 * Prisma 7 no longer accepts `url` inside the datasource block in
 * schema.prisma. Connection details for the CLI (migrate, introspect, studio)
 * belong here; the runtime client gets its connection through a driver
 * adapter in src/index.ts. Two places, one environment variable.
 */

import 'dotenv/config';
import path from 'node:path';
import { defineConfig, env } from 'prisma/config';

export default defineConfig({
  schema: path.join('prisma', 'schema.prisma'),
  datasource: {
    url: env('DATABASE_URL'),
  },
  migrations: {
    path: path.join('prisma', 'migrations'),
    seed: 'tsx src/seed.ts',
  },
});
