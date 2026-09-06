'use client';

/**
 * Last-resort error boundary.
 *
 * API failures never reach here — they are values, handled by ServiceDown. So
 * anything that lands on this page is a genuine bug in the dashboard, and the
 * page says so rather than blaming the network. `reset()` re-renders the
 * segment, which is worth offering because a transient render error often
 * clears.
 */

import { useEffect } from 'react';
import Link from 'next/link';
import styles from './error.module.css';

export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // The server digest is the only handle on the real stack in production.
    console.error('Unhandled error in the Koine dashboard', error);
  }, [error]);

  return (
    <main id="main" className={styles.wrap}>
      <div className={styles.panel}>
        <div className={styles.rule} />
        <h1 className={styles.title}>Something in the dashboard broke</h1>
        <p className={styles.body}>
          This is a fault in the web app itself, not in the Winnow or Ford services — API failures
          are handled in-page and never reach here.
        </p>
        {error.digest && <p className={styles.digest}>Digest: {error.digest}</p>}
        <div className={styles.actions}>
          <button type="button" className={styles.button} onClick={reset}>
            Try again
          </button>
          <Link href="/" className={styles.button}>
            Back to the start
          </Link>
        </div>
      </div>
    </main>
  );
}
