'use client';

/**
 * Client-side only because the active nav item depends on the current path.
 * Nothing else in the header needs the browser.
 */

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cx } from '@/lib/cx';
import styles from './SiteHeader.module.css';

const LINKS = [
  { href: '/projects', label: 'Projects' },
  { href: '/languages', label: 'Languages' },
] as const;

const SOURCE_URL = 'https://github.com/wpf002/koine';

export function SiteHeader({ wide = false }: { wide?: boolean }) {
  const pathname = usePathname();

  return (
    <header className={cx(styles.header, wide && styles.wide)}>
      <div className={styles.inner}>
        <Link href="/" className={styles.brand}>
          <span className={styles.mark} aria-hidden="true">
            κ
          </span>
          Koine
        </Link>
        <nav className={styles.nav} aria-label="Products">
          {LINKS.map((link) => {
            const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={cx(styles.link, active && styles.active)}
                aria-current={active ? 'page' : undefined}
              >
                {link.label}
              </Link>
            );
          })}
          <a href={SOURCE_URL} className={styles.source}>
            Source
          </a>
        </nav>
      </div>
    </header>
  );
}
