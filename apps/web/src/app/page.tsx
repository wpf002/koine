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

const FOOTNOTES = [
  'Measured on published Bibles from the eBible corpus, with English as the source.',
  'Swahili, Tagalog and Spanish were kept out of tuning.',
  'The demo draft is made up and has nine planted errors.',
] as const;

const STEPS = [
  {
    href: '/languages',
    title: 'Pick a Bible to Adapt From',
    body: 'Find your language and start a project from the closest related Bible.',
    go: 'Languages',
    featured: false,
  },
  {
    href: '/projects/new',
    title: 'Bring In Your Draft',
    body: 'Drop in the source and draft as Paratext USFM exports.',
    go: 'Import Project',
    featured: false,
  },
  {
    href: '/projects',
    title: 'Check From the Top',
    body: 'Run the checks, read the first finding, mark it, and move to the next.',
    go: 'Projects',
    featured: true,
  },
] as const;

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
                Pick a Source Bible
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

        <ol className={styles.products} aria-label="Where to Start">
          {STEPS.map((step, index) => (
            <li key={step.href}>
              <Link
                href={step.href}
                className={`${styles.product} ${step.featured ? styles.productFeatured : ''}`}
              >
                <span className={styles.productKind}>Step {index + 1}</span>
                <h2>{step.title}</h2>
                <p>{step.body}</p>
                <span className={styles.productGo}>{step.go} →</span>
              </Link>
            </li>
          ))}
        </ol>

        <footer className={styles.footnote}>
          <ul>
            {FOOTNOTES.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </footer>
      </main>
    </>
  );
}
