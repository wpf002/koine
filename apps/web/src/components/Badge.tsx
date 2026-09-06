/**
 * Badges for the four enums that appear throughout both products.
 *
 * These have no interactivity, so they stay server components and are simply
 * called as functions when a client component renders them.
 */

import type { CheckType, FindingStatus, ScriptureStatus, Severity } from '@koine/types';
import { CHECK_META, SCRIPTURE_LABEL, SEVERITY_LABEL, STATUS_LABEL } from '@/lib/domain';
import { cx } from '@/lib/cx';
import styles from './Badge.module.css';

export function CheckBadge({ type, short = false }: { type: CheckType; short?: boolean }) {
  const meta = CHECK_META[type];
  return (
    <span className={cx(styles.badge, styles.check)} title={meta.blurb}>
      {short ? meta.short : meta.label}
    </span>
  );
}

const SEVERITY_CLASS: Record<Severity, string | undefined> = {
  HIGH: styles.high,
  MEDIUM: styles.medium,
  LOW: styles.low,
};

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <span className={cx(styles.badge, styles.severity, SEVERITY_CLASS[severity])}>
      {/* The visible text is the label alone; the prefix orients a screen
          reader landing on the badge inside a dense row. */}
      <span className="visually-hidden">Severity: </span>
      {SEVERITY_LABEL[severity]}
    </span>
  );
}

const STATUS_CLASS: Record<FindingStatus, string | undefined> = {
  OPEN: undefined,
  REVIEWED: styles.reviewed,
  DISMISSED: styles.dismissed,
  FIXED: styles.fixed,
};

export function StatusBadge({ status }: { status: FindingStatus }) {
  return (
    <span className={cx(styles.badge, styles.status, STATUS_CLASS[status])}>
      {STATUS_LABEL[status]}
    </span>
  );
}

const SCRIPTURE_CLASS: Record<ScriptureStatus, string | undefined> = {
  NONE: styles.scriptureNONE,
  PORTIONS: styles.scripturePORTIONS,
  NEW_TESTAMENT: styles.scriptureNEW_TESTAMENT,
  FULL_BIBLE: styles.scriptureFULL_BIBLE,
};

export function ScriptureBadge({ status }: { status: ScriptureStatus }) {
  return (
    <span className={cx(styles.badge, styles.scripture, SCRIPTURE_CLASS[status])}>
      {SCRIPTURE_LABEL[status]}
    </span>
  );
}
