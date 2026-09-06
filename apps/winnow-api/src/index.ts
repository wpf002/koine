/**
 * Winnow API entry point.
 *
 * The only file that reads the environment, starts a listener, or ends the
 * process. Everything testable lives in ./server.ts.
 */

import 'dotenv/config';

import { prisma } from '@koine/db';
import { buildServer, defaultLoggerOptions } from './server.js';

const PORT = Number(process.env['WINNOW_PORT'] ?? 3001);
const HOST = process.env['WINNOW_HOST'] ?? '0.0.0.0';

/**
 * How long an in-flight request gets to finish before the process exits
 * anyway. A check run holds an open transaction, so cutting it off instantly
 * would leave a run stuck in RUNNING; ten seconds covers the persist step for
 * anything but a whole Bible, and the deploy platform's own kill timeout is
 * the backstop beyond that.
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
  console.error('winnow-api failed to start', error);
  process.exit(1);
});
