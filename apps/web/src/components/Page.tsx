/**
 * The container and heading block every non-queue page uses.
 *
 * The review queue deliberately does not use this: it is a full-viewport
 * working surface, not a document.
 */

import Link from 'next/link';
import type { ReactNode } from 'react';
import styles from './Page.module.css';

export function PageShell({ children }: { children: ReactNode }) {
  return (
    <main id="main" className={styles.shell}>
      {children}
    </main>
  );
}

export function PageIntro({
  eyebrow,
  title,
  lede,
  backTo,
  aside,
}: {
  eyebrow?: string;
  title: ReactNode;
  lede?: ReactNode;
  backTo?: { href: string; label: string };
  aside?: ReactNode;
}) {
  return (
    <div className={styles.intro}>
      <div className={styles.introText}>
        {backTo && (
          <Link href={backTo.href} className={styles.crumb}>
            <span aria-hidden="true">←</span> {backTo.label}
          </Link>
        )}
        {eyebrow && <p className={styles.eyebrow}>{eyebrow}</p>}
        <h1 className={styles.title}>{title}</h1>
        {lede && <p className={styles.lede}>{lede}</p>}
      </div>
      {aside && <div className={styles.aside}>{aside}</div>}
    </div>
  );
}
