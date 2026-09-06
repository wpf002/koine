/**
 * "There is nothing here" as a first-class state.
 *
 * Distinguished from the error panel on purpose: an empty queue after a clean
 * run is a good outcome, and it should not look like a failure.
 */

import type { ReactNode } from 'react';
import { cx } from '@/lib/cx';
import styles from './EmptyState.module.css';

export function EmptyState({
  title,
  body,
  action,
  compact = false,
}: {
  title: string;
  body?: string;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={cx(styles.empty, compact && styles.compact)}>
      <h3 className={styles.title}>{title}</h3>
      {body && <p className={styles.body}>{body}</p>}
      {action && <div className={styles.action}>{action}</div>}
    </div>
  );
}
