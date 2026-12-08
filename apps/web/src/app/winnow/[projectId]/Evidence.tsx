/**
 * Per-check evidence rendering.
 *
 * A finding's `evidence` is `Record<string, unknown>` by contract — each check
 * writes its own keys. Rendering it as a generic key/value dump would be
 * honest but useless: what makes a finding actionable is seeing the *thing the
 * check compared*. So each check type gets a purpose-built view, and the raw
 * JSON stays available in a collapsed details element for anyone debugging the
 * engine.
 *
 * Every value is read through the narrowing helpers in lib/domain, so a check
 * that changes its evidence keys degrades to a missing row rather than a
 * crash.
 */

import type { CheckType } from '@koine/types';
import type { QueueFinding } from '@/lib/contracts';
import {
  CHECK_META,
  encodingKindLabel,
  evBoolean,
  evIssueKinds,
  evNumber,
  evString,
  evStringArray,
  evVerseRefs,
  integer,
  percent,
} from '@/lib/domain';
import { cx } from '@/lib/cx';
import styles from './Evidence.module.css';

export function Evidence({ finding }: { finding: QueueFinding }) {
  const meta = CHECK_META[finding.checkType];

  return (
    <section className={styles.evidence} aria-label="Evidence">
      <div className={styles.head}>
        <h3 className={styles.title}>Evidence</h3>
        <span className={styles.checkName}>{meta.label}</span>
      </div>
      <p className={styles.blurb}>{meta.blurb}</p>

      <Body finding={finding} />

      <details className={styles.raw}>
        <summary>Raw evidence</summary>
        <pre>{JSON.stringify(finding.evidence, null, 2)}</pre>
      </details>
    </section>
  );
}

function Body({ finding }: { finding: QueueFinding }) {
  const { evidence, checkType } = finding;

  switch (checkType) {
    case 'TERM_INCONSISTENCY':
      return <TermConsistency evidence={evidence} />;
    case 'TERM_REJECTED':
      return <TermRejected evidence={evidence} />;
    case 'PARALLEL_PASSAGE_MISMATCH':
      return <ParallelPassage finding={finding} />;
    case 'STRUCTURAL_OMISSION':
    case 'STRUCTURAL_ADDITION':
      return <Structural evidence={evidence} kind={checkType} />;
    case 'UNTRANSLATED':
      return <Untranslated evidence={evidence} />;
    case 'ENCODING':
      return <Encoding evidence={evidence} />;
    case 'SEMANTIC_DRIFT':
      return <SemanticDrift evidence={evidence} />;
    case 'REVISION_SWAP':
      return <RevisionSwap evidence={evidence} />;
    default:
      return <p className={styles.note}>No structured view for this check type.</p>;
  }
}

// ---------------------------------------------------------------------------
// Key terms
// ---------------------------------------------------------------------------

/** A grouped finding can list hundreds of verses; past this the list scrolls. */
const MISSED_REFS_SHOWN = 60;

function RevisionSwap({ evidence }: { evidence: Record<string, unknown> }) {
  const from = evString(evidence, 'from');
  const to = evString(evidence, 'to');
  const rate = evNumber(evidence, 'rate');
  const revisedVerses = evNumber(evidence, 'revisedVerses');
  const pending = evVerseRefs(evidence, 'verses');
  const pendingCount = evNumber(evidence, 'pendingCount') ?? pending.length;
  const hidden = pendingCount - Math.min(pending.length, MISSED_REFS_SHOWN);

  return (
    <>
      <dl className={styles.facts}>
        <div className={styles.fact}>
          <dt>Old Word</dt>
          <dd>{from ?? '—'}</dd>
        </div>
        <div className={styles.fact}>
          <dt>Revised To</dt>
          <dd>{to ?? '—'}</dd>
        </div>
        <div className={styles.fact}>
          <dt>Swapped In</dt>
          <dd>
            {rate === null ? '—' : percent(rate)}
            {revisedVerses !== null && ` (${integer(revisedVerses)} verses)`}
          </dd>
        </div>
      </dl>

      <div className={styles.group}>
        <span className={styles.groupLabel}>Still In {integer(pendingCount)} Verses</span>
        <ul className={styles.refList}>
          {pending.slice(0, MISSED_REFS_SHOWN).map((ref) => (
            <li key={ref}>{ref}</li>
          ))}
          {hidden > 0 && <li className={styles.refMore}>+{integer(hidden)} more</li>}
        </ul>
      </div>
    </>
  );
}

function TermConsistency({ evidence }: { evidence: Record<string, unknown> }) {
  const lemma = evString(evidence, 'sourceLemma');
  const gloss = evString(evidence, 'gloss');
  const approved = evStringArray(evidence, 'approved');
  const occurrences = evNumber(evidence, 'occurrencesInProject');
  const rendered = evNumber(evidence, 'renderedConsistently');
  const consistency = evNumber(evidence, 'consistency');
  const missed = evVerseRefs(evidence, 'verses');
  const missCount = evNumber(evidence, 'missCount') ?? missed.length;
  const hidden = missCount - Math.min(missed.length, MISSED_REFS_SHOWN);

  return (
    <>
      <dl className={styles.facts}>
        <div className={styles.fact}>
          <dt>Source term</dt>
          <dd>{lemma ?? '—'}</dd>
        </div>
        <div className={styles.fact}>
          <dt>Occurrences</dt>
          <dd>{occurrences === null ? '—' : integer(occurrences)}</dd>
        </div>
        <div className={styles.fact}>
          <dt>Rendered</dt>
          <dd>{rendered === null ? '—' : integer(rendered)}</dd>
        </div>
      </dl>

      {gloss && <p className={styles.note}>Gloss: {gloss}</p>}

      {missCount > 1 && (
        <div className={styles.group}>
          <span className={styles.groupLabel}>Missing In {integer(missCount)} Verses</span>
          <ul className={styles.refList}>
            {missed.slice(0, MISSED_REFS_SHOWN).map((ref) => (
              <li key={ref}>{ref}</li>
            ))}
            {hidden > 0 && <li className={styles.refMore}>+{integer(hidden)} more</li>}
          </ul>
        </div>
      )}

      <div className={styles.group}>
        <span className={styles.groupLabel}>Approved renderings</span>
        {approved.length > 0 ? (
          <div className={styles.chips}>
            {approved.map((rendering) => (
              <span key={rendering} className={cx(styles.chip, styles.chipApproved)}>
                {rendering}
              </span>
            ))}
          </div>
        ) : (
          <p className={styles.note}>None recorded.</p>
        )}
      </div>

      {consistency !== null && (
        <div className={styles.group}>
          <span className={styles.groupLabel}>Consistency across this project</span>
          <div className={styles.meter}>
            <div
              className={cx(
                styles.meterFill,
                consistency >= 0.8 ? styles.meterFillPositive : styles.meterFillWarn,
              )}
              style={{ width: `${Math.round(consistency * 100)}%` }}
            />
          </div>
          <p className={styles.note}>
            {/*
              This sentence is the whole reason the check is scored the way it
              is: a term rendered consistently everywhere else makes this miss
              suspicious, whereas a term rendered inconsistently everywhere
              probably means the term list is wrong, not the draft.
            */}
            {percent(consistency)} of the {occurrences ?? 0} verses using this term render it with
            an approved form.{' '}
            {consistency >= 0.8
              ? missCount > 1
                ? 'The term is otherwise stable, so these verses stand out. Decide once whether they need the approved form or the list needs another rendering.'
                : 'The term is otherwise stable, so this verse stands out.'
              : 'The term is unstable across the project — the term list itself may need revisiting before this draft does.'}
          </p>
        </div>
      )}
    </>
  );
}

function TermRejected({ evidence }: { evidence: Record<string, unknown> }) {
  const lemma = evString(evidence, 'sourceLemma');
  const rejected = evString(evidence, 'rejectedRendering');
  const approved = evStringArray(evidence, 'approved');

  return (
    <>
      <div className={styles.group}>
        <span className={styles.groupLabel}>
          Rejected rendering found in the draft{lemma ? ` for “${lemma}”` : ''}
        </span>
        <div className={styles.chips}>
          <span className={cx(styles.chip, styles.chipRejected)}>{rejected ?? 'unknown'}</span>
        </div>
      </div>

      <div className={styles.group}>
        <span className={styles.groupLabel}>Use instead</span>
        {approved.length > 0 ? (
          <div className={styles.chips}>
            {approved.map((rendering) => (
              <span key={rendering} className={cx(styles.chip, styles.chipApproved)}>
                {rendering}
              </span>
            ))}
          </div>
        ) : (
          <p className={styles.note}>
            No approved rendering is recorded for this term, so the team needs to agree one before
            this can be fixed.
          </p>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Parallel passage
// ---------------------------------------------------------------------------

function ParallelPassage({ finding }: { finding: QueueFinding }) {
  const { evidence } = finding;
  const pairedRef = evString(evidence, 'pairedRef');
  const pairedDraft = evString(evidence, 'pairedDraft');
  const label = evString(evidence, 'label');
  const kind = evString(evidence, 'pairKind');
  const sourceOverlap = evNumber(evidence, 'sourceOverlap');
  const draftOverlap = evNumber(evidence, 'draftOverlap');

  return (
    <>
      {label && (
        <p className={styles.note} style={{ marginBottom: 'var(--s-4)' }}>
          {label}
          {kind ? ` · ${kind}` : ''}
        </p>
      )}

      <div className={styles.pair}>
        <div className={styles.pairSide}>
          <span className={styles.pairRef}>{finding.verse.ref}</span>
          <span className={styles.pairLabel}>Draft</span>
          <p className={styles.pairText}>{finding.verse.draft ?? 'Not drafted.'}</p>
        </div>
        <div className={styles.pairSide}>
          <span className={styles.pairRef}>{pairedRef ?? 'Parallel verse'}</span>
          <span className={styles.pairLabel}>Draft</span>
          <p className={styles.pairText}>{pairedDraft ?? 'Not available.'}</p>
        </div>
      </div>

      <div className={styles.group} style={{ marginTop: 'var(--s-5)' }}>
        <span className={styles.groupLabel}>Token overlap</span>
        <Meter label="In the source" value={sourceOverlap} positive />
        <Meter label="In the drafts" value={draftOverlap} />
        <p className={styles.note}>
          {/* The check only fires when the source genuinely repeats itself, so
              the gap between these two bars *is* the finding. */}
          The source repeats itself here, but the two drafts share much less. Divergence is not
          automatically wrong — but it needs a reason, and spotting it takes no knowledge of the
          target language.
        </p>
      </div>
    </>
  );
}

function Meter({
  label,
  value,
  positive = false,
}: {
  label: string;
  value: number | null;
  positive?: boolean;
}) {
  return (
    <div className={styles.meterRow}>
      <span className={styles.meterLabel}>{label}</span>
      <div className={styles.meter}>
        <div
          className={cx(styles.meterFill, positive && styles.meterFillPositive)}
          style={{ width: `${Math.round((value ?? 0) * 100)}%` }}
        />
      </div>
      <span className={styles.meterValue}>{value === null ? '—' : percent(value)}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Structural
// ---------------------------------------------------------------------------

function Structural({
  evidence,
  kind,
}: {
  evidence: Record<string, unknown>;
  kind: Extract<CheckType, 'STRUCTURAL_OMISSION' | 'STRUCTURAL_ADDITION'>;
}) {
  const sourceTokens = evNumber(evidence, 'sourceTokens');
  const draftTokens = evNumber(evidence, 'draftTokens');
  const ratio = evNumber(evidence, 'ratio');
  const median = evNumber(evidence, 'projectMedianRatio');
  const z = evNumber(evidence, 'robustZ');

  // The scale runs 0..2x the project median so the median always sits at the
  // centre; a verse further out than that is pinned to the edge rather than
  // silently clipped.
  const scaleMax = median !== null && median > 0 ? median * 2 : 2;
  const position = ratio === null ? null : Math.min(100, Math.max(0, (ratio / scaleMax) * 100));

  return (
    <>
      <dl className={styles.facts}>
        <div className={styles.fact}>
          <dt>Source tokens</dt>
          <dd>{sourceTokens === null ? '—' : integer(sourceTokens)}</dd>
        </div>
        <div className={cx(styles.fact, styles.factAlert)}>
          <dt>Draft tokens</dt>
          <dd>{draftTokens === null ? '—' : integer(draftTokens)}</dd>
        </div>
        <div className={styles.fact}>
          <dt>Ratio</dt>
          <dd>{ratio === null ? '—' : ratio.toFixed(2)}</dd>
        </div>
        <div className={styles.fact}>
          <dt>Robust z</dt>
          <dd>{z === null ? '—' : z.toFixed(2)}</dd>
        </div>
      </dl>

      <div className={styles.group}>
        <span className={styles.groupLabel}>This verse against the project&rsquo;s own median</span>
        <div className={styles.scale}>
          {median !== null && (
            <div className={styles.scaleMedian} style={{ left: '50%' }}>
              <span className={styles.scaleMedianLabel}>median {median.toFixed(2)}</span>
            </div>
          )}
          {position !== null && (
            <div className={styles.scaleValue} style={{ left: `${position}%` }}>
              <span className={styles.scaleValueLabel}>{ratio?.toFixed(2)}</span>
            </div>
          )}
        </div>
        <div className={styles.scaleAxis}>
          <span>0.00</span>
          <span>{scaleMax.toFixed(2)}</span>
        </div>
        <p className={styles.note}>
          {/* Explaining the statistic matters: a consultant who does not trust
              the threshold will ignore the whole check type. */}
          The threshold is set from this project&rsquo;s own median and median absolute deviation,
          not a fixed number of words — absolute length means nothing across languages. Median and
          MAD are used rather than mean and standard deviation because genealogies and repeated
          formulae are genuine outliers that would otherwise widen the threshold until real{' '}
          {kind === 'STRUCTURAL_OMISSION' ? 'omissions' : 'additions'} hid inside it.
        </p>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Untranslated, encoding, drift
// ---------------------------------------------------------------------------

function Untranslated({ evidence }: { evidence: Record<string, unknown> }) {
  const overlap = evNumber(evidence, 'tokenOverlap');
  const identical = evBoolean(evidence, 'identical');
  const sample = evString(evidence, 'sample');

  return (
    <>
      <dl className={styles.facts}>
        <div className={cx(styles.fact, styles.factAlert)}>
          <dt>Token overlap with source</dt>
          <dd>{overlap === null ? '—' : percent(overlap, 1)}</dd>
        </div>
        <div className={styles.fact}>
          <dt>Byte-identical</dt>
          <dd>{identical === null ? '—' : identical ? 'yes' : 'no'}</dd>
        </div>
      </dl>

      {sample && (
        <div className={styles.group}>
          <span className={styles.groupLabel}>Draft, first 120 characters</span>
          <code className={styles.sample}>{sample}</code>
        </div>
      )}

      <p className={styles.note}>
        This is usually a copy-paste during setup, a placeholder that survived review, or an import
        that filled the draft column from the wrong file.
      </p>
    </>
  );
}

function Encoding({ evidence }: { evidence: Record<string, unknown> }) {
  const kinds = evIssueKinds(evidence, 'issues');

  if (kinds.length === 0) {
    return <p className={styles.note}>The check reported no specific issue kinds.</p>;
  }

  return (
    <div className={styles.group}>
      <span className={styles.groupLabel}>Problems found in the draft text</span>
      <ul className={styles.issues}>
        {kinds.map((kind, index) => (
          <li key={`${kind}-${index}`} className={styles.issue}>
            <span className={styles.issueKind}>{kind}</span>
            <span>{encodingKindLabel(kind)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SemanticDrift({ evidence }: { evidence: Record<string, unknown> }) {
  const similarity = evNumber(evidence, 'similarity');
  const backTranslation = evString(evidence, 'backTranslation');

  return (
    <>
      <div className={styles.group}>
        <span className={styles.groupLabel}>Source-to-back-translation similarity</span>
        <Meter label="Similarity" value={similarity} />
        <p className={styles.note}>
          Scored by the ML service against the back-translation, not the draft itself. Anything
          under 0.60 is surfaced; the check produces nothing at all when the service is unavailable,
          rather than guessing.
        </p>
      </div>

      {backTranslation && (
        <div className={styles.group}>
          <span className={styles.groupLabel}>Back-translation used</span>
          <p className={styles.pairText}>{backTranslation}</p>
        </div>
      )}
    </>
  );
}
