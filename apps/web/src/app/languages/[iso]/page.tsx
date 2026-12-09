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
  COMPONENT_LABEL,
  COMPONENT_ORDER,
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
  const allThin = donors.length > 0 && donors.every(isThin);

  return (
    <>
      <SiteHeader />
      <PageShell>
        <PageIntro
          eyebrow="Target Language"
          title={language.name}
          backTo={{ href: '/languages', label: 'Languages' }}
        />
        <TargetSummary language={language} />

        <section className={styles.section} aria-labelledby="donors-title">
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle} id="donors-title">
              Bibles to Adapt From
            </h2>
            {allThin && (
              <span
                className={styles.thin}
                tabIndex={0}
                title={`No wordlist yet. Fewer than ${THIN_EVIDENCE_THRESHOLD} concepts are shared with any donor, so each match rests on family tree, script and Scripture. The order holds; the numbers are rough. Upload a wordlist below to sharpen it.`}
              >
                Estimate
              </span>
            )}
            {donorsResult.ok && donorsResult.data.computedAt && (
              <span className={styles.sectionMeta}>
                Computed {new Date(donorsResult.data.computedAt).toLocaleDateString()}
              </span>
            )}
          </div>

          {donorsResult.ok ? (
            <DonorList donors={donors} texts={texts} target={language} allThin={allThin} />
          ) : (
            <ServiceDown problem={donorsResult.problem} />
          )}
        </section>

        <section className={styles.section} aria-labelledby="plan-title">
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle} id="plan-title">
              Words to Collect First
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

const SCRIPT_NAMES = new Intl.DisplayNames(['en'], { type: 'script' });

function scriptName(code: string | null | undefined): string {
  if (!code) return 'Unknown';
  return SCRIPT_NAMES.of(code) ?? code;
}

function TargetSummary({ language }: { language: LanguageSummary }) {
  const concepts = language.wordlistConceptCount;
  return (
    <dl className={styles.summary}>
      <div className={styles.fact}>
        <dt>ISO</dt>
        <dd className={styles.factMono}>{language.iso}</dd>
      </div>
      <div className={styles.fact}>
        <dt>Family</dt>
        <dd>{language.family ?? 'Unclassified'}</dd>
      </div>
      <div className={styles.fact}>
        <dt>Script</dt>
        <dd title={language.script ?? undefined}>{scriptName(language.script)}</dd>
      </div>
      {typeof language.speakers === 'number' && (
        <div className={styles.fact}>
          <dt>Speakers</dt>
          <dd className={styles.factNumber}>{compactNumber(language.speakers)}</dd>
        </div>
      )}
      {typeof concepts === 'number' && (
        <div className={styles.fact}>
          <dt>Wordlist</dt>
          <dd className={cx(concepts === 0 && styles.factEmpty)}>
            {concepts === 0 ? 'None' : `${integer(concepts)} Concepts`}
          </dd>
        </div>
      )}
      <div className={styles.fact}>
        <dt>Scripture</dt>
        <dd className={styles.factStack}>
          <ScriptureBadge status={language.scriptureStatus} />
          {language.scriptureSource && (
            <span className={styles.factSource}>{language.scriptureSource}</span>
          )}
        </dd>
      </div>
      {language.ancestry && language.ancestry.length > 0 && (
        <div className={cx(styles.fact, styles.factWide)}>
          <dt>Classification</dt>
          <dd>
            <ol className={styles.ancestry}>
              {language.ancestry.map((node, index) => (
                <li
                  key={node}
                  className={cx(index === language.ancestry!.length - 1 && styles.ancestryLeaf)}
                >
                  {node}
                </li>
              ))}
            </ol>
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
  allThin,
}: {
  donors: DonorRanking[];
  texts: Map<string, CorpusTranslation> | null;
  target: LanguageSummary;
  /** When every donor is thin the section head says so once, so rows skip the marker. */
  allThin: boolean;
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
    <>
      <div className={styles.tableWrap}>
        <table className={styles.donorTable}>
          <caption className="visually-hidden">Bibles to adapt from, ranked by suitability</caption>
          <thead>
            <tr>
              <th scope="col" className={styles.rankCell}>
                #
              </th>
              <th scope="col">Donor</th>
              <th scope="col" className={styles.matchHead}>
                Match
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
                markThin={!allThin && isThin(donor)}
              />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function isThin(donor: DonorRanking): boolean {
  return donor.evidenceCount < THIN_EVIDENCE_THRESHOLD;
}

function DonorRow({
  donor,
  rank,
  text,
  target,
  markThin,
}: {
  donor: DonorRanking;
  rank: number;
  /** Per-row marker, used only when some donors have enough evidence and some do not. */
  markThin: boolean;
  /** undefined when the corpus lookup failed and the column is hidden. */
  text: CorpusTranslation | null | undefined;
  target: LanguageSummary;
}) {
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
      <td className={styles.matchCell} title={componentSummary(donor.components)}>
        <div className={cx(styles.match, donor.score === 0 && styles.scoreZero)}>
          {markThin && (
            <span
              className={styles.thin}
              title={`${integer(donor.evidenceCount)} shared wordlist concepts. Below ${THIN_EVIDENCE_THRESHOLD}, the match rests on family tree, script and Scripture.`}
            >
              Estimate
            </span>
          )}
          <span className={styles.matchTrack} aria-hidden="true">
            <span
              className={styles.matchFill}
              style={{ transform: `scaleX(${Math.min(1, Math.max(0, donor.score))})` }}
            />
          </span>
          <span className={styles.matchValue}>{donor.score.toFixed(2)}</span>
        </div>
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

function componentSummary(components: DonorComponents): string {
  return COMPONENT_ORDER.map((key) => `${COMPONENT_LABEL[key]} ${components[key].toFixed(2)}`).join(
    ' · ',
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
      <p
        className={cx(styles.notice, !isApproximation && styles.noticeOk)}
        title={
          isApproximation
            ? 'Order is reliable. Percentages are estimates from concept frequency, not a loaded corpus.'
            : `Measured against ${plan.source?.translationId ?? 'the source corpus'}, verse by verse.`
        }
      >
        <span className={styles.noticeLabel}>{isApproximation ? 'Approximate' : 'Measured'}</span>
      </p>

      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <caption className="visually-hidden">
            Elicitation plan, ranked by marginal coverage
          </caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Concept</th>
              {!isApproximation && (
                <th scope="col" className={styles.numeric}>
                  Verses
                </th>
              )}
              <th scope="col">Scripture Covered</th>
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
      </td>
      {measured && <td className={styles.numeric}>{integer(item.verseCount ?? 0)}</td>}
      <td className={styles.coverageCell}>
        <div className={styles.coverageBar}>
          <div className={styles.coverageFill} style={{ width: `${coverage * 100}%` }} />
          <span className={styles.coverageText}>{percent(coverage, 1)}</span>
        </div>
      </td>
    </tr>
  );
}
