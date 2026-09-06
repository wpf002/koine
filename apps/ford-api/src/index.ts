/**
 * Ford API entry point.
 *
 * The only file that reads the environment, starts a listener, or ends the
 * process. Everything testable lives in ./server.ts.
 */

import 'dotenv/config';

import { prisma } from '@koine/db';
import { buildServer, defaultLoggerOptions } from './server.js';

const PORT = Number(process.env['FORD_PORT'] ?? 3002);
const HOST = process.env['FORD_HOST'] ?? '0.0.0.0';

/**
 * How long an in-flight request gets to finish before the process exits
 * anyway. A donor recompute holds an open transaction that rewrites a
 * target's whole candidate set; cutting it off instantly would roll it back
 * needlessly, and ten seconds covers it on any realistic candidate pool.
 */
const SHUTDOWN_GRACE_MS = 10_000;

async function main(): Promise<void> {
  const app = await buildServer({ logger: defaultLoggerOptions() });

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    // A second Ctrl-C during shutdown should not start a second shutdown.
    if (shuttingDown) return;
    shuttingDown = true;

    app.log.info({ signal }, 'shutting down');
    const timer = setTimeout(() => {
      app.log.error({ signal }, 'shutdown timed out; exiting anyway');
      process.exit(1);
    }, SHUTDOWN_GRACE_MS);
    // Do not keep the event loop alive purely to run the kill timer.
    timer.unref();

    try {
      // Close the server first so no new request can open a connection the
      // client is about to disconnect.
      await app.close();
      await prisma.$disconnect();
      clearTimeout(timer);
      process.exit(0);
    } catch (error) {
      app.log.error({ err: error }, 'error during shutdown');
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ port: PORT, host: HOST });
}

main().catch((error: unknown) => {
  // The logger may not exist yet, so this is the one place console is right.
  console.error('ford-api failed to start', error);
  process.exit(1);
});
