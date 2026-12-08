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
  { value: '0.9–1.4%', label: 'False Positives', note: 'On four published Bibles' },
  { value: '91%', label: 'Recall', note: '220 injected defects' },
  { value: '100%', label: 'Precision at 100', note: 'Top of a 31k-verse queue' },
  { value: '<1s', label: 'Per Bible', note: 'No GPU, no network' },
];

export default function LandingPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className={styles.page}>
        <section className={styles.hero}>
          <div className={styles.heroText}>
            <p className={styles.eyebrow}>Bible Translation Checking</p>
            <h1 className={styles.headline}>
              Read the worst verses <em>first</em>.
            </h1>
            <p className={styles.lede}>
              Drafts wait years for a consultant. Winnow ranks every verse by how likely it is
              wrong, so a checker with ten hours spends them on the ten hours that matter.
            </p>
            <div className={styles.actions}>
              <Link href="/winnow" className="btn btn--primary btn--lg">
                Open Review Queue
              </Link>
              <Link href="/ford" className="btn btn--lg">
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
          <Link href="/winnow" className={`${styles.product} ${styles.productFeatured}`}>
            <span className={styles.productKind}>After Drafting</span>
            <h2>Winnow</h2>
            <p>Ranks findings from seven checks into one queue with a stop line.</p>
            <ul>
              <li>Paratext USFM import</li>
              <li>Evidence on every finding</li>
              <li>Keyboard review: j, k, a, d</li>
            </ul>
            <span className={styles.productGo}>Projects →</span>
          </Link>
          <Link href="/ford" className={styles.product}>
            <span className={styles.productKind}>Before Drafting</span>
            <h2>Ford</h2>
            <p>Ranks which existing Bible to adapt from, and which words to collect first.</p>
            <ul>
              <li>Five scored components, shown apart</li>
              <li>Confidence shrinks on thin evidence</li>
              <li>Elicitation plan by corpus coverage</li>
            </ul>
            <span className={styles.productGo}>Languages →</span>
          </Link>
        </section>

        <footer className={styles.footnote}>
          <p>
            Figures from the eBible corpus with English as source; Swahili, Tagalog and Spanish held
            out. The demo is a constructed register with nine planted defects, not scripture.
          </p>
        </footer>
      </main>
    </>
  );
}
