/**
 * Cumulative share of finding weight against verses read, in ranked order,
 * with the stop line where the target is reached. The curve's bend is the
 * argument for ranking: a steep start means the top of the queue holds most
 * of the problem.
 */

import { COVERAGE_TARGET, coveredShare, cumulativeShares, itemsToReach } from '@/lib/coverage';
import { integer, percent } from '@/lib/domain';
import styles from './CoverageCurve.module.css';

const WIDTH = 320;
const HEIGHT = 120;
const PAD_X = 4;
const PAD_TOP = 10;
const PAD_BOTTOM = 4;

export function CoverageCurve({
  weights,
  read,
  compact = false,
}: {
  /** One weight per verse, highest first. */
  weights: readonly number[];
  /** Whether each verse, same order, has been read. Omit for a static picture. */
  read?: readonly boolean[];
  compact?: boolean;
}) {
  const shares = cumulativeShares(weights);
  const stop = itemsToReach(shares, COVERAGE_TARGET);
  const covered = read ? coveredShare(weights, read) : null;
  const count = weights.length;

  const x = (index: number) => PAD_X + (count === 0 ? 0 : (index / count) * (WIDTH - PAD_X * 2));
  const y = (share: number) => HEIGHT - PAD_BOTTOM - share * (HEIGHT - PAD_TOP - PAD_BOTTOM);

  const points = [
    `${x(0)},${y(0)}`,
    ...shares.map((share, index) => `${x(index + 1)},${y(share)}`),
  ];
  const line = `M${points.join(' L')}`;
  const area = `${line} L${x(count)},${y(0)} Z`;

  const label =
    stop === null
      ? 'No findings to cover.'
      : `Reading the top ${stop} of ${count} flagged verses covers ${percent(COVERAGE_TARGET)} of the finding weight.`;

  return (
    <figure className={compact ? `${styles.figure} ${styles.compact}` : styles.figure}>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className={styles.svg}
        role="img"
        aria-label={label}
        preserveAspectRatio="none"
      >
        <line
          x1={PAD_X}
          x2={WIDTH - PAD_X}
          y1={y(COVERAGE_TARGET)}
          y2={y(COVERAGE_TARGET)}
          className={styles.target}
        />
        <path d={area} className={styles.area} />
        <path d={line} className={styles.line} vectorEffect="non-scaling-stroke" />
        {stop !== null && (
          <line
            x1={x(stop)}
            x2={x(stop)}
            y1={PAD_TOP / 2}
            y2={HEIGHT - PAD_BOTTOM}
            className={styles.stop}
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      <figcaption className={styles.caption}>
        {stop === null ? (
          <span>No findings yet</span>
        ) : (
          <>
            <span className={styles.stat}>
              <strong>{integer(stop)}</strong>
              <span>
                of {integer(count)} verses cover {percent(COVERAGE_TARGET)}
              </span>
            </span>
            {covered !== null && (
              <span className={styles.stat}>
                <strong>{percent(covered)}</strong>
                <span>Covered</span>
              </span>
            )}
          </>
        )}
      </figcaption>
    </figure>
  );
}
