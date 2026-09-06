/**
 * Landing page.
 *
 * The repo is public, so this page is also the argument for the work. It is
 * written to be falsifiable rather than persuasive: each claim is one a
 * translation consultant could disagree with out loud, and the two products
 * are described by what they refuse to do as much as by what they do.
 *
 * Fully static — no data fetching, so it renders whether or not either API is
 * running.
 */

import Link from 'next/link';
import { SiteHeader } from '@/components/SiteHeader';
import styles from './page.module.css';

export default function LandingPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className={styles.page}>
        <section className={styles.hero}>
          <p className={styles.eyebrow}>Open tooling for low-resource Bible translation</p>
          <h1 className={styles.headline}>
            The hard part is not drafting. It is <em>checking</em>.
          </h1>
          <p className={styles.lede}>
            A translation team can produce a draft of a gospel in months. Getting that draft
            checked can take years, because checking requires a consultant who reads the source
            languages, and there are far fewer of those than there are translation projects.{' '}
            <strong>Drafts sit in queues waiting on scarce attention.</strong>
          </p>
          <p className={styles.lede}>
            Koine is two tools aimed at that scarcity from opposite ends. Winnow decides what a
            consultant should read first. Ford decides which existing translation a new project
            should build from, and which words to collect before anyone starts. Neither replaces
            the expert judgement; both try to spend it better.
          </p>
        </section>

        <div className={styles.cards}>
          <Link href="/winnow" className={styles.card}>
            <div className={styles.cardHead}>
              <h2 className={styles.cardName}>Winnow</h2>
              <span className={styles.cardKind}>Review triage</span>
            </div>
            <p className={styles.cardClaim}>
              The product is the ordering, not the checks.
            </p>
            <p className={styles.cardBody}>
              Seven deterministic checks read a draft against its source, its own key-term list,
              and its own internal consistency. Each finding carries a calibrated score, and the
              queue is sorted by it. A reviewer works top-down and stops when the hours run out,
              having seen the worst of it.
            </p>
            <ul className={styles.cardList}>
              <li>Ranked queue with per-check evidence a reviewer can argue with</li>
              <li>Runs offline — only semantic drift needs the ML service</li>
              <li>Parallel-passage checks a community reviewer can use without the source language</li>
            </ul>
            <span className={styles.cardGo}>Open the review queue →</span>
          </Link>

          <Link href="/ford" className={styles.card}>
            <div className={styles.cardHead}>
              <h2 className={styles.cardName}>Ford</h2>
              <span className={styles.cardKind}>Donor ranking &amp; elicitation</span>
            </div>
            <p className={styles.cardClaim}>
              Turn a decision made once, early, into a number with a visible breakdown.
            </p>
            <p className={styles.cardBody}>
              Adapting from a closely related translation is the workhorse of low-resource
              translation: it converts a zero-resource language into a one-hop-from-resourced
              language. Which donor to adapt from is usually expert judgement, made at the start
              and hard to revisit. Ford scores every candidate and shows its components.
            </p>
            <ul className={styles.cardList}>
              <li>Five weighted components, each shown separately with its evidence count</li>
              <li>A plain-language rationale, so a linguist argues with the reasoning</li>
              <li>An elicitation plan ordered by marginal corpus coverage</li>
            </ul>
            <span className={styles.cardGo}>Browse languages →</span>
          </Link>
        </div>

        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>What both tools assume</h2>
          <div className={styles.claims}>
            <article className={styles.claim}>
              <h3>Ranking beats detection</h3>
              <p>
                A checker that finds every problem and presents them unsorted has moved the work,
                not reduced it. Calibrating the scores matters more than adding more checks,
                because a reviewer with limited hours reads from the top and stops. Winnow reports
                how many findings cover 80% of the total weight, so the point of diminishing
                returns is visible rather than guessed at.
              </p>
            </article>
            <article className={styles.claim}>
              <h3>A score nobody can question is useless</h3>
              <p>
                Every number in either product decomposes. A donor ranking shows its five
                components and how many shared wordlist concepts it rests on; below twenty, Ford
                shrinks the lexical term toward genealogy and says so. A finding shows the
                evidence the check actually used. Disagreement should land on the reasoning.
              </p>
            </article>
            <article className={styles.claim}>
              <h3>The field has no GPU</h3>
              <p>
                Six of Winnow&rsquo;s seven checks are pure functions over text — no model, no
                network, no database. The one check that needs the ML service returns nothing when
                it is absent rather than guessing. Ford&rsquo;s ranking and its greedy elicitation
                planner both run in milliseconds on a laptop.
              </p>
            </article>
          </div>
        </section>

        <footer className={styles.footnote}>
          <p>
            The demo project is a constructed Malay-like register written for this repository with
            nine deliberately planted defects, one per check. It is not scripture and no
            translation decision should rest on it. The point is that the checks measure internal
            consistency, which an invented but disciplined register demonstrates honestly.
          </p>
          <p>
            This dashboard reads two services: <code>NEXT_PUBLIC_WINNOW_API_URL</code> and{' '}
            <code>NEXT_PUBLIC_FORD_API_URL</code>. Either can be down without affecting the other,
            and each page says so plainly when it is.
          </p>
        </footer>
      </main>
    </>
  );
}
