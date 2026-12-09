/**
 * Coverage math for the queue's stop line.
 *
 * A reviewer reads verses in ranked order. After reading n of them they have
 * covered shares[n - 1] of the total finding weight. The stop line is the
 * first n where that share reaches the target.
 */

export const COVERAGE_TARGET = 0.8;

/** Running share of total weight after each item, in the order given. */
export function cumulativeShares(weights: readonly number[]): number[] {
  const total = weights.reduce((sum, weight) => sum + Math.max(0, weight), 0);
  if (total === 0) return weights.map(() => 0);

  let running = 0;
  return weights.map((weight) => {
    running += Math.max(0, weight);
    return running / total;
  });
}

/** How many items must be read to reach `target`, or null if never reached. */
export function itemsToReach(shares: readonly number[], target: number): number | null {
  const index = shares.findIndex((share) => share >= target - Number.EPSILON);
  return index === -1 ? null : index + 1;
}

/**
 * Share of total weight covered by the items marked as read. Items need not
 * be read in order, so this sums their weight rather than reading the curve.
 */
export function coveredShare(weights: readonly number[], read: readonly boolean[]): number {
  const total = weights.reduce((sum, weight) => sum + Math.max(0, weight), 0);
  if (total === 0) return 0;
  const covered = weights.reduce(
    (sum, weight, index) => sum + (read[index] ? Math.max(0, weight) : 0),
    0,
  );
  return covered / total;
}
