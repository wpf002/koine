/**
 * Route-level loading skeleton.
 *
 * Every data route pairs with one of these through a `loading.tsx`, so a slow
 * or hanging API produces a page that is visibly working rather than a blank
 * document. `aria-busy` plus a polite live label tells a screen reader the
 * same thing the shimmer tells a sighted reader.
 */

import styles from './Loading.module.css';

export function Loading({ label = 'Loading…', rows = 4 }: { label?: string; rows?: number }) {
  return (
    <div className={styles.wrap} aria-busy="true">
      <p className={styles.label} aria-live="polite">
        {label}
      </p>
      <div className={styles.bars}>
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className={styles.bar} />
        ))}
      </div>
    </div>
  );
}
