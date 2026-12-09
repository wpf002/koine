import Link from 'next/link';
import { SiteHeader } from '@/components/SiteHeader';
import { PageIntro, PageShell } from '@/components/Page';
import styles from './error.module.css';

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <PageShell>
        <PageIntro eyebrow="404" title="Page Not Found" />
        <div className={styles.actions}>
          <Link href="/projects" className={styles.button}>
            Projects
          </Link>
          <Link href="/languages" className={styles.button}>
            Languages
          </Link>
        </div>
      </PageShell>
    </>
  );
}
