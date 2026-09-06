/**
 * The failure state for an unreachable or erroring API.
 *
 * This dashboard talks to two services that are started independently, so
 * "one of them is off" is a routine local-development state, not a crash. The
 * panel therefore has one job: say which service, and give the exact command
 * that starts it. No stack trace, no retry spinner, no apology.
 */

import type { ServiceProblem } from '@/lib/api';
import { cx } from '@/lib/cx';
import styles from './ServiceDown.module.css';

function title(problem: ServiceProblem): string {
  switch (problem.kind) {
    case 'unreachable':
      return `${problem.service.label} is not running`;
    case 'http':
      return `${problem.service.label} returned an error`;
    case 'malformed':
      return `${problem.service.label} sent an unexpected response`;
  }
}

function guidance(problem: ServiceProblem): string {
  switch (problem.kind) {
    case 'unreachable':
      return 'Nothing is listening at that address. Start the service and reload this page — no data was lost, and nothing else on the dashboard is affected.';
    case 'http':
      return problem.status === 404
        ? 'The service is running but does not have this record. It may not have been seeded yet.'
        : 'The service is running but could not complete this request. Its logs will have the detail.';
    case 'malformed':
      return 'The service answered successfully but the body was not JSON this dashboard could read. This usually means a version mismatch between the API and the dashboard.';
  }
}

export function ServiceDown({ problem }: { problem: ServiceProblem }) {
  const isHardError = problem.kind !== 'unreachable';

  return (
    // `role="alert"` would interrupt; this is the whole page's content, and a
    // screen reader arriving at it will read it in order anyway.
    <section className={styles.panel} aria-labelledby="service-down-title">
      <div className={cx(styles.rule, isHardError && styles.ruleError)} />
      <h2 className={styles.title} id="service-down-title">
        {title(problem)}
      </h2>
      <p className={styles.message}>{guidance(problem)}</p>

      {problem.kind === 'unreachable' && (
        <div className={styles.section}>
          <h3 className={styles.sectionTitle}>Start it with</h3>
          <code className={styles.command}>{problem.service.startCommand}</code>
        </div>
      )}

      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>Details</h3>
        <dl className={styles.detail}>
          <dt>Service</dt>
          <dd>{problem.service.label}</dd>
          <dt>Request</dt>
          <dd>
            {problem.service.baseUrl}
            {problem.path}
          </dd>
          {problem.status !== undefined && (
            <>
              <dt>Status</dt>
              <dd>{problem.status}</dd>
            </>
          )}
          <dt>Reported</dt>
          <dd>{problem.message}</dd>
        </dl>
      </div>
    </section>
  );
}
