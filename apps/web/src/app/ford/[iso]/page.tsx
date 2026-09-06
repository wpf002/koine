/**
 * Donor ranking and elicitation plan for one target language.
 *
 * Entirely server-rendered — nothing here needs the browser. Three requests
 * fail independently: the language, the donor ranking, and the plan are three
 * separate answers to three separate questions, and losing one should not
 * blank the other two.
 */

import type { Metadata } from 'next';
import type { DonorComponents, DonorRanking, ElicitationItem } from '@koine/types';
import { FORD, request } from '@/lib/api';
import type {
  DonorsResponse,
  ElicitationResponse,
  LanguageSummary,
} from '@/lib/contracts';
import {
  COMPONENT_BLURB,
  COMPONENT_LABEL,
  COMPONENT_ORDER,
  COMPONENT_WEIGHT,
  compactNumber,
  integer,
  percent,
  THIN_EVIDENCE_THRESHOLD,
  type ComponentKey,
} from '@/lib/domain';
import { cx } from '@/lib/cx';
import { SiteHeader } from '@/components/SiteHeader';
import { PageIntro, PageShell } from '@/components/Page';
import { ScriptureBadge } from '@/components/Badge';
import { ServiceDown } from '@/components/ServiceDown';
import { EmptyState } from '@/components/EmptyState';
import styles from './page.module.css';

export const dynamic = 'force-dynamic';

/** Matches ElicitationQuerySchema's default. */
const BUDGET = 200;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ iso: string }>;
}): Promise<Metadata> {
  const { iso } = await params;
  return { title: `Donors for ${iso}` };
}

export default async function FordLanguagePage({
  params,
}: {
  params: Promise<{ iso: string }>;
}) {
  const { iso } = await params;

  const [languageResult, donorsResult, planResult] = await Promise.all([
    request<LanguageSummary>(FORD, `/v1/languages/${iso}`),
    request<DonorsResponse>(FORD, `/v1/languages/${iso}/donors?limit=10`),
    request<ElicitationResponse>(FORD, `/v1/languages/${iso}/elicitation?budget=${BUDGET}`),
  ]);

  // The language itself is the page's subject; without it there is nothing to
  // frame the other two answers with.
  if (!languageResult.ok) {
    return (
      <>
        <SiteHeader />
        <PageShell>
          <PageIntro
            eyebrow="Ford"
            title={iso}
            backTo={{ href: '/ford', label: 'All languages' }}
          />
          <ServiceDown problem={languageResult.problem} />
        </PageShell>
      </>
    );
  }

  const language = languageResult.data;

  return (
    <>
      <SiteHeader />
      <PageShell>
        <PageIntro
          eyebrow="Ford · target language"
          title={language.name}
          backTo={{ href: '/ford', label: 'All languages' }}
          aside={<TargetSummary language={language} />}
        />

        <section className={styles.section} aria-labelledby="donors-title">
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle} id="donors-title">
              Donor languages
            </h2>
            {donorsResult.ok && donorsResult.data.computedAt && (
              <span className={styles.sectionMeta}>
                Computed {new Date(donorsResult.data.computedAt).toLocaleDateString()}
              </span>
            )}
          </div>
          <p className={styles.sectionLede}>
            Ranked by suitability for adaptation into {language.name}. Each score is a weighted sum
            of five components, shown separately so the reasoning can be argued with rather than
            just the verdict. A donor with no scripture of its own scores zero regardless of how
            closely related it is — there is nothing to adapt from.
          </p>

          {donorsResult.ok ? (
            <DonorList donors={donorsResult.data.donors ?? donorsResult.data.items ?? []} />
          ) : (
            <ServiceDown problem={donorsResult.problem} />
          )}
        </section>

        <section className={styles.section} aria-labelledby="plan-title">
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle} id="plan-title">
              Elicitation plan
            </h2>
          </div>
          <p className={styles.sectionLede}>
            Which concepts to collect from speakers first, chosen greedily to maximise the number
            of source verses that become mostly-known. Key terms are forced into the first pass:
            they are usually rare, so a pure coverage objective would bury them, and a translation
            that renders common words well and &ldquo;covenant&rdquo; badly is not usable.
          </p>

          {planResult.ok ? (
            <ElicitationPlan plan={planResult.data} />
          ) : (
            <ServiceDown problem={planResult.problem} />
          )}
        </section>
      </PageShell>
    </>
  );
}

// ---------------------------------------------------------------------------
// Target summary
// ---------------------------------------------------------------------------

function TargetSummary({ language }: { language: LanguageSummary }) {
  return (
    <dl className={styles.summary}>
      <div>
        <dt>ISO 639-3</dt>
        <dd className="mono">{language.iso}</dd>
      </div>
      <div>
        <dt>Family</dt>
        <dd>{language.family ?? 'Unclassified'}</dd>
      </div>
      <div>
        <dt>Script</dt>
        <dd>{language.script ?? 'Unknown'}</dd>
      </div>
      {typeof language.speakers === 'number' && (
        <div>
          <dt>Speakers</dt>
          <dd>{compactNumber(language.speakers)}</dd>
        </div>
      )}
      <div>
        <dt>Scripture</dt>
        <dd>
          <ScriptureBadge status={language.scriptureStatus} />
          {language.scriptureSource ? ` · ${language.scriptureSource}` : ''}
        </dd>
      </div>
      {language.ancestry && language.ancestry.length > 0 && (
        <div>
          <dt>Classification</dt>
          <dd className={styles.ancestry}>
            {language.ancestry.map((node, index) => (
              <span key={node}>
                {index > 0 && <span className={styles.ancestrySep}>›</span>}
                {node}
              </span>
            ))}
          </dd>
        </div>
      )}
    </dl>
  );
}

// ---------------------------------------------------------------------------
// Donors
// ---------------------------------------------------------------------------

function DonorList({ donors }: { donors: DonorRanking[] }) {
  if (donors.length === 0) {
    return (
      <EmptyState
        title="No donor ranking yet"
        body="Nothing has been computed for this language. POST to /v1/languages/{iso}/donors/recompute to build one."
      />
    );
  }

  return (
    <ul className={styles.donors}>
      {donors.map((donor, index) => (
        <li key={donor.donorIso}>
          <DonorCard donor={donor} rank={index + 1} />
        </li>
      ))}
    </ul>
  );
}

function DonorCard({ donor, rank }: { donor: DonorRanking; rank: number }) {
  const thin = donor.evidenceCount < THIN_EVIDENCE_THRESHOLD;

  return (
    <article className={cx(styles.donor, rank === 1 && donor.score > 0 && styles.donorTop)}>
      <div className={styles.rank} aria-hidden="true">
        {rank}
      </div>
      <div>
        <div className={styles.donorHead}>
          <h3 className={styles.donorName}>
            <span className="visually-hidden">Rank {rank}: </span>
            {donor.donorName}
          </h3>
          <span className={styles.donorIso}>{donor.donorIso}</span>
          <span className={cx(styles.donorScore, donor.score === 0 && styles.donorScoreZero)}>
            {donor.score.toFixed(2)}
          </span>
        </div>

        <p className={styles.rationale}>{donor.rationale}</p>

        <div className={styles.components}>
          {COMPONENT_ORDER.map((key) => (
            <ComponentBar key={key} componentKey={key} components={donor.components} />
          ))}
        </div>

        <p className={cx(styles.evidence, thin && styles.evidenceThin)}>
          {/*
            The evidence count is not decoration. Below twenty shared concepts
            Ford deliberately shrinks the lexical term toward the tree signal,
            so a reader comparing two donors needs to know which of them the
            lexical bar is actually speaking for.
          */}
          {integer(donor.evidenceCount)} shared wordlist concept
          {donor.evidenceCount === 1 ? '' : 's'}
          {thin
            ? ` — below ${THIN_EVIDENCE_THRESHOLD}, so the lexical component's weight is shrunk toward genealogy.`
            : ' — enough for the lexical component to carry its full weight.'}
        </p>
      </div>
    </article>
  );
}

function ComponentBar({
  componentKey,
  components,
}: {
  componentKey: ComponentKey;
  components: DonorComponents;
}) {
  const value = components[componentKey];
  const weight = COMPONENT_WEIGHT[componentKey];

  return (
    <div className={styles.component}>
      <span className={styles.componentLabel} title={COMPONENT_BLURB[componentKey]}>
        {COMPONENT_LABEL[componentKey]}{' '}
        <span className={styles.componentWeight}>×{weight.toFixed(2)}</span>
      </span>
      <div
        className={styles.componentBar}
        role="meter"
        aria-valuemin={0}
        aria-valuemax={1}
        aria-valuenow={value}
        aria-label={`${COMPONENT_LABEL[componentKey]}: ${value.toFixed(2)} of 1`}
      >
        <div
          className={cx(styles.componentFill, value < 0.2 && styles.componentFillWeak)}
          style={{ width: `${Math.round(value * 100)}%` }}
        />
      </div>
      <span className={styles.componentValue}>{value.toFixed(2)}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Elicitation plan
// ---------------------------------------------------------------------------

function ElicitationPlan({ plan }: { plan: ElicitationResponse }) {
  const items = plan.items ?? [];
  const isApproximation = plan.basis === 'frequency-approximation';

  if (items.length === 0) {
    return (
      <EmptyState
        title="No plan available"
        body="There are no concept occurrences to plan over. The corpus for this source text may not have been loaded yet."
      />
    );
  }

  return (
    <>
      <div className={cx(styles.notice, !isApproximation && styles.noticeOk)}>
        <span className={styles.noticeLabel}>
          {isApproximation ? 'Approximate' : 'Measured'}
        </span>
        <p>
          {isApproximation ? (
            <>
              Coverage here is estimated from stored concept frequencies, not measured against a
              loaded source corpus. The <em>ordering</em> is still the right one to work from, but
              the percentages are estimates — do not plan a budget against them as if they were
              measurements. Load the source corpus to get real figures.
            </>
          ) : (
            <>
              Coverage is measured against the loaded source corpus: each figure is the actual
              share of source tokens the plan accounts for.
            </>
          )}
        </p>
      </div>

      <dl className={styles.planStats}>
        <div>
          <dt>Concepts planned</dt>
          <dd>{integer(items.length)}</dd>
        </div>
        {typeof plan.tokenCoverage === 'number' && (
          <div>
            <dt>Token coverage</dt>
            <dd>{percent(plan.tokenCoverage, 1)}</dd>
          </div>
        )}
        {typeof plan.readableVerses === 'number' && (
          <div>
            <dt>Verses readable</dt>
            <dd>
              {integer(plan.readableVerses)}
              {typeof plan.totalVerses === 'number' ? ` / ${integer(plan.totalVerses)}` : ''}
            </dd>
          </div>
        )}
      </dl>

      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <caption className="visually-hidden">
            Elicitation plan, ranked by marginal coverage
          </caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Concept</th>
              <th scope="col">Domain</th>
              <th scope="col" className={styles.numeric}>
                Marginal
              </th>
              <th scope="col" className={styles.numeric}>
                New verses
              </th>
              <th scope="col">Cumulative coverage</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <PlanRow key={`${item.rank}-${item.conceptKey}`} item={item} />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function PlanRow({ item }: { item: ElicitationItem }) {
  const coverage = Math.min(1, Math.max(0, item.cumulativeCoverage));

  return (
    <tr>
      <td className={styles.rankCell}>{item.rank}</td>
      <td>
        <span className={styles.gloss}>{item.gloss}</span>
        {item.keyTerm && (
          <span className={styles.keyTerm} title="Theologically load-bearing; elicited early regardless of frequency">
            key term
          </span>
        )}
        <span className={styles.conceptKey}>{item.conceptKey}</span>
      </td>
      <td className={styles.domain}>{item.domain ?? '—'}</td>
      <td className={styles.numeric}>{integer(item.marginalCoverage)}</td>
      <td className={styles.numeric}>{integer(item.newlyReadableVerses)}</td>
      <td className={styles.coverageCell}>
        <div className={styles.coverageBar}>
          <div className={styles.coverageFill} style={{ width: `${coverage * 100}%` }} />
          <span className={styles.coverageText}>{percent(coverage, 1)}</span>
        </div>
      </td>
    </tr>
  );
}
