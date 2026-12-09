import Link from 'next/link';
import { SiteHeader } from '@/components/SiteHeader';
import { PageIntro, PageShell } from '@/components/Page';
import styles from './error.module.css';

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <PageShell>
        <PageIntro
          eyebrow="404"
          title="Page Not Found"
          lede="The two products live at /winnow and /ford. Everything else is a project or language id, and this one did not resolve."
        />
        <div className={styles.actions}>
          <Link href="/winnow" className={styles.button}>
            Winnow projects
          </Link>
          <Link href="/ford" className={styles.button}>
            Ford languages
          </Link>
        </div>
      </PageShell>
    </>
  );
}
