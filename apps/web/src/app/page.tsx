/**
 * Landing page. Static, so it renders with both APIs down.
 *
 * The figures are the measured results from README.md ("Measured
 * performance"). The preview rows are the demo project's real ranked output
 * from `pnpm db:seed` plus one run; if the seed or the checks change, these
 * must change with them.
 */

import Link from 'next/link';
import type { CheckType } from '@koine/types';
import { CheckBadge } from '@/components/Badge';
import { CoverageCurve } from '@/components/CoverageCurve';
import { SiteHeader } from '@/components/SiteHeader';
import styles from './page.module.css';

const DEMO_QUEUE: { ref: string; check: CheckType; message: string; score: number }[] = [
  {
    ref: 'MRK 1:6',
    check: 'UNTRANSLATED',
    message: 'Draft is identical to the source text.',
    score: 0.98,
  },
  {
    ref: 'MRK 1:34',
    check: 'TERM_REJECTED',
    message: 'Uses “hantu”, a rejected rendering of “spirit”.',
    score: 0.95,
  },
  {
    ref: 'MRK 1:5',
    check: 'STRUCTURAL_OMISSION',
    message: 'Much shorter than the rest of Mark.',
    score: 0.87,
  },
  {
    ref: 'MRK 2:9',
    check: 'STRUCTURAL_OMISSION',
    message: 'Much shorter than the rest of Mark.',
    score: 0.86,
  },
];

const DEMO_WEIGHTS = [0.98, 0.95, 0.8743, 0.8581, 0.85, 0.8149, 0.7625, 0.7625, 0.6795];

const FIGURES = [
  { value: '0.9–1.4%', label: 'Wrongly Flagged', note: 'Verses in four published Bibles' },
  { value: '91%', label: 'Errors Caught', note: '220 planted errors' },
  { value: '100%', label: 'Top 100 Correct', note: 'Of a 31,000-verse queue' },
  { value: '<1s', label: 'Per Bible', note: 'Runs on a laptop, offline' },
];

export default function LandingPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className={styles.page}>
        <section className={styles.hero}>
          <div className={styles.heroText}>
            <p className={styles.eyebrow}>For Bible Translation Teams</p>
            <h1 className={styles.headline}>
              Check the verses that need it <em>first</em>.
            </h1>
            <p className={styles.lede}>
              Consultant time is the slowest step in a translation. Koine ranks every verse in a
              draft by how likely it needs a fix. The consultant starts at the top.
            </p>
            <div className={styles.actions}>
              <Link href="/projects" className="btn btn--primary btn--lg">
                Open Review Queue
              </Link>
              <Link href="/languages" className="btn btn--lg">
                Rank Donors
              </Link>
            </div>
          </div>

          <div className={styles.preview} aria-label="Demo review queue, Mark 1–2">
            <div className={styles.previewHead}>
              <span>Demo · Mark 1–2</span>
              <span className={styles.previewMono}>9 Findings</span>
            </div>
            <ol className={styles.previewList}>
              {DEMO_QUEUE.map((row, index) => (
                <li key={row.ref} className={index === 0 ? styles.previewActive : undefined}>
                  <span className={styles.previewRef}>{row.ref}</span>
                  <span className={styles.previewMsg}>{row.message}</span>
                  <CheckBadge type={row.check} short />
                  <span className={styles.previewScore}>{row.score.toFixed(2)}</span>
                </li>
              ))}
            </ol>
            <div className={styles.previewCurve}>
              <CoverageCurve weights={DEMO_WEIGHTS} compact />
            </div>
          </div>
        </section>

        <section className={styles.figures} aria-label="Measured performance">
          {FIGURES.map((figure) => (
            <div key={figure.label} className={styles.figure}>
              <strong>{figure.value}</strong>
              <span className={styles.figureLabel}>{figure.label}</span>
              <span className={styles.figureNote}>{figure.note}</span>
            </div>
          ))}
        </section>

        <section className={styles.products}>
          <Link href="/projects" className={`${styles.product} ${styles.productFeatured}`}>
            <span className={styles.productKind}>After Drafting</span>
            <h2>Check a Draft</h2>
            <p>Puts a draft in order for consultant check.</p>
            <ul>
              <li>Imports Paratext USFM</li>
              <li>Shows why each verse was flagged</li>
              <li>Spreads a revision&rsquo;s word changes to unrevised books</li>
            </ul>
            <span className={styles.productGo}>Projects →</span>
          </Link>
          <Link href="/languages" className={styles.product}>
            <span className={styles.productKind}>Before Drafting</span>
            <h2>Plan a Translation</h2>
            <p>Picks the Bible to adapt from and the words to collect from speakers first.</p>
            <ul>
              <li>Ranks related languages that have Scripture</li>
              <li>Marks scores with little evidence behind them</li>
              <li>Orders words by how much Scripture they cover</li>
            </ul>
            <span className={styles.productGo}>Languages →</span>
          </Link>
        </section>

        <footer className={styles.footnote}>
          <p>
            Measured on published Bibles from the eBible corpus, with English as the source.
            Swahili, Tagalog and Spanish were kept out of tuning. The demo draft is made up and has
            nine planted errors.
          </p>
        </footer>
      </main>
    </>
  );
}
