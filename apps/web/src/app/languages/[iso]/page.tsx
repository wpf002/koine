/**
 * Donor ranking and elicitation plan for one target language.
 *
 * Entirely server-rendered — nothing here needs the browser. Three requests
 * fail independently: the language, the donor ranking, and the plan are three
 * separate answers to three separate questions, and losing one should not
 * blank the other two.
 */

import type { Metadata } from 'next';
import type { DonorComponents, DonorRanking } from '@koine/types';
import { FORD, request, toList, WINNOW } from '@/lib/api';
import type {
  CorpusTranslation,
  DonorsResponse,
  ElicitationResponse,
  LanguageSummary,
  MeasuredElicitationItem,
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
} from '@/lib/domain';
import { cx } from '@/lib/cx';
import { SiteHeader } from '@/components/SiteHeader';
import { PageIntro, PageShell } from '@/components/Page';
import { ScriptureBadge } from '@/components/Badge';
import { ServiceDown } from '@/components/ServiceDown';
import { EmptyState } from '@/components/EmptyState';
import { StartProjectButton } from '@/components/StartProjectButton';
import { WordlistUpload } from '@/components/WordlistUpload';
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

export default async function LanguagePage({ params }: { params: Promise<{ iso: string }> }) {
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
            eyebrow="Target Language"
            title={iso}
            backTo={{ href: '/languages', label: 'Languages' }}
          />
          <ServiceDown problem={languageResult.problem} />
        </PageShell>
      </>
    );
  }

  const language = languageResult.data;
  const donors = donorsResult.ok ? (donorsResult.data.donors ?? donorsResult.data.items ?? []) : [];
  const texts = await donorTexts(donors);

  return (
    <>
      <SiteHeader />
      <PageShell>
        <PageIntro
          eyebrow="Target Language"
          title={language.name}
          backTo={{ href: '/languages', label: 'Languages' }}
          aside={<TargetSummary language={language} />}
        />

        <section className={styles.section} aria-labelledby="donors-title">
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle} id="donors-title">
              Donor Languages
            </h2>
            {donorsResult.ok && donorsResult.data.computedAt && (
              <span className={styles.sectionMeta}>
                Computed {new Date(donorsResult.data.computedAt).toLocaleDateString()}
              </span>
            )}
          </div>

          {donorsResult.ok ? (
            <DonorList donors={donors} texts={texts} target={language} />
          ) : (
            <ServiceDown problem={donorsResult.problem} />
          )}
        </section>

        <section className={styles.section} aria-labelledby="plan-title">
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle} id="plan-title">
              Elicitation Plan
            </h2>
            <span className={styles.headAction}>
              <WordlistUpload iso={language.iso} />
            </span>
          </div>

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
      {typeof language.wordlistConceptCount === 'number' && (
        <div>
          <dt>Wordlist</dt>
          <dd>{integer(language.wordlistConceptCount)} Concepts</dd>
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

/**
 * The eBible text each donor could start a project from. Winnow being down
 * costs the Start Project column, not the ranking, so a failure maps to null.
 */
async function donorTexts(donors: DonorRanking[]): Promise<Map<string, CorpusTranslation> | null> {
  if (donors.length === 0) return new Map();
  const isos = donors.map((donor) => donor.donorIso).join(',');
  const result = await request<unknown>(WINNOW, `/v1/corpus/translations?iso=${isos}`);
  if (!result.ok) return null;
  return new Map(toList<CorpusTranslation>(result.data).map((text) => [text.iso, text]));
}

function DonorList({
  donors,
  texts,
  target,
}: {
  donors: DonorRanking[];
  texts: Map<string, CorpusTranslation> | null;
  target: LanguageSummary;
}) {
  if (donors.length === 0) {
    return (
      <EmptyState
        title="No Ranking Yet"
        body="No related language with Scripture is ranked for this one."
      />
    );
  }

  return (
    <div className={styles.tableWrap}>
      <table className={styles.donorTable}>
        <caption className="visually-hidden">
          Donor languages ranked by suitability, with the five score components
        </caption>
        <thead>
          <tr>
            <th scope="col" className={styles.rankCell}>
              #
            </th>
            <th scope="col">Donor</th>
            <th scope="col" className={styles.componentHead}>
              <span className={styles.legend}>
                {COMPONENT_ORDER.map((key) => (
                  <span key={key} className={styles.legendItem} title={COMPONENT_BLURB[key]}>
                    <span className={styles.swatch} data-component={key} aria-hidden="true" />
                    {COMPONENT_LABEL[key]}
                    <span className={styles.componentWeight}>
                      ×{COMPONENT_WEIGHT[key].toFixed(2)}
                    </span>
                  </span>
                ))}
              </span>
            </th>
            <th
              scope="col"
              className={styles.numeric}
              title={`Shared wordlist concepts. Below ${THIN_EVIDENCE_THRESHOLD}, lexical weight shifts to genealogy and the score is shrunk.`}
            >
              Evidence
            </th>
            <th scope="col" className={styles.numeric}>
              Score
            </th>
            {texts && (
              <th scope="col" title="The fullest openly licensed Bible in the eBible corpus">
                Source Text
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {donors.map((donor, index) => (
            <DonorRow
              key={donor.donorIso}
              donor={donor}
              rank={index + 1}
              text={texts ? (texts.get(donor.donorIso) ?? null) : undefined}
              target={target}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DonorRow({
  donor,
  rank,
  text,
  target,
}: {
  donor: DonorRanking;
  rank: number;
  /** undefined when the corpus lookup failed and the column is hidden. */
  text: CorpusTranslation | null | undefined;
  target: LanguageSummary;
}) {
  const thin = donor.evidenceCount < THIN_EVIDENCE_THRESHOLD;
  return (
    <tr className={cx(rank === 1 && donor.score > 0 && styles.donorTop)}>
      <td className={styles.rankCell}>{rank}</td>
      <th scope="row" className={styles.donorCell}>
        <span className={styles.donorName}>
          {donor.donorName} <span className={styles.donorIso}>{donor.donorIso}</span>
        </span>
        <span className={styles.rationale}>
          {withoutNamePrefix(donor.rationale, donor.donorName)}
        </span>
      </th>
      <td>
        <ComponentBar components={donor.components} />
      </td>
      <td className={styles.numeric}>
        {integer(donor.evidenceCount)}
        {thin && <span className={styles.thin}>Thin</span>}
      </td>
      <td className={cx(styles.numeric, styles.scoreCell, donor.score === 0 && styles.scoreZero)}>
        {donor.score.toFixed(2)}
      </td>
      {text !== undefined && (
        <td>
          {text ? (
            <div className={styles.startCell}>
              <span className={styles.textTitle} title={text.id}>
                {text.title} · {integer(text.verseCount)} verses
              </span>
              <StartProjectButton
                targetIso={target.iso}
                targetName={target.name}
                donorIso={donor.donorIso}
                donorName={donor.donorName}
              />
            </div>
          ) : (
            <span className={styles.noText} title="No openly licensed text in the eBible corpus">
              No Open Text
            </span>
          )}
        </td>
      )}
    </tr>
  );
}

/** The engine's rationale opens with "Name: "; the row already shows the name. */
function withoutNamePrefix(rationale: string, name: string): string {
  const prefix = `${name}: `;
  return rationale.startsWith(prefix) ? rationale.slice(prefix.length) : rationale;
}

/**
 * The five components as one bar: each segment is a component's value times
 * its weight, so the segments show what each contributed and the empty end
 * shows what the donor could not earn. The score itself can differ, because
 * thin evidence shifts and shrinks the weights.
 */
function ComponentBar({ components }: { components: DonorComponents }) {
  const summary = COMPONENT_ORDER.map(
    (key) => `${COMPONENT_LABEL[key]} ${components[key].toFixed(2)}`,
  ).join(', ');
  return (
    <div className={styles.compBar} role="img" aria-label={summary}>
      {COMPONENT_ORDER.map((key) => {
        const share = components[key] * COMPONENT_WEIGHT[key];
        return (
          <span
            key={key}
            className={styles.compSegment}
            data-component={key}
            style={{ flexGrow: share, flexBasis: 0 }}
            title={`${COMPONENT_LABEL[key]}: ${components[key].toFixed(2)}`}
          />
        );
      })}
      <span
        className={styles.compRemainder}
        style={{
          flexGrow: COMPONENT_ORDER.reduce(
            (rest, key) => rest - components[key] * COMPONENT_WEIGHT[key],
            1,
          ),
          flexBasis: 0,
        }}
      />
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
      <EmptyState title="No Plan Available" body="No concepts are loaded for this source text." />
    );
  }

  return (
    <>
      <div className={cx(styles.notice, !isApproximation && styles.noticeOk)}>
        <span className={styles.noticeLabel}>{isApproximation ? 'Approximate' : 'Measured'}</span>
        <p>
          {isApproximation
            ? 'Order is reliable. Percentages are estimates from concept frequency, not a loaded corpus.'
            : `Measured against ${plan.source?.translationId ?? 'the source corpus'}, verse by verse.`}
        </p>
      </div>

      <dl className={styles.planStats}>
        <div>
          <dt>Concepts Planned</dt>
          <dd>{integer(items.length)}</dd>
        </div>
        {typeof plan.tokenCoverage === 'number' && (
          <div>
            <dt>Token Coverage</dt>
            <dd>{percent(plan.tokenCoverage, 1)}</dd>
          </div>
        )}
        {typeof plan.readableVerses === 'number' && (
          <div>
            <dt>Verses Readable</dt>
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
              {!isApproximation && (
                <th scope="col" className={styles.numeric}>
                  Verses
                </th>
              )}
              {!isApproximation && (
                <th scope="col" className={styles.numeric}>
                  New Readable
                </th>
              )}
              <th scope="col">Cumulative Coverage</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <PlanRow
                key={`${item.rank}-${item.conceptKey}`}
                item={item}
                measured={!isApproximation}
              />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function PlanRow({ item, measured }: { item: MeasuredElicitationItem; measured: boolean }) {
  const coverage = Math.min(1, Math.max(0, item.cumulativeCoverage));

  return (
    <tr>
      <td className={styles.rankCell}>{item.rank}</td>
      <td>
        <span className={styles.gloss}>{item.gloss}</span>
        {item.keyTerm && (
          <span
            className={styles.keyTerm}
            title="Collected early because the translation depends on it"
          >
            Key Term
          </span>
        )}
        <span className={styles.conceptKey}>{item.conceptKey}</span>
      </td>
      <td className={styles.domain}>{item.domain ?? '—'}</td>
      <td className={styles.numeric}>{integer(item.marginalCoverage)}</td>
      {measured && <td className={styles.numeric}>{integer(item.verseCount ?? 0)}</td>}
      {measured && <td className={styles.numeric}>{integer(item.newlyReadableVerses)}</td>}
      <td className={styles.coverageCell}>
        <div className={styles.coverageBar}>
          <div className={styles.coverageFill} style={{ width: `${coverage * 100}%` }} />
          <span className={styles.coverageText}>{percent(coverage, 1)}</span>
        </div>
      </td>
    </tr>
  );
}
