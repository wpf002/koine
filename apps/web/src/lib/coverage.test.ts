import { describe, expect, it } from 'vitest';
import { COVERAGE_TARGET, coveredShare, cumulativeShares, itemsToReach } from './coverage';

describe('cumulativeShares', () => {
  it('returns the running share of total weight', () => {
    expect(cumulativeShares([2, 1, 1])).toEqual([0.5, 0.75, 1]);
  });

  it('returns zeros when there is no weight', () => {
    expect(cumulativeShares([0, 0])).toEqual([0, 0]);
  });

  it('ignores negative weights', () => {
    expect(cumulativeShares([1, -5, 1])).toEqual([0.5, 0.5, 1]);
  });
});

describe('itemsToReach', () => {
  it('counts items up to and including the one that crosses the target', () => {
    expect(itemsToReach([0.5, 0.75, 0.9, 1], COVERAGE_TARGET)).toBe(3);
  });

  it('treats an exact hit as reached', () => {
    expect(itemsToReach(cumulativeShares([4, 1]), COVERAGE_TARGET)).toBe(1);
  });

  it('returns null for an empty queue', () => {
    expect(itemsToReach([], COVERAGE_TARGET)).toBeNull();
  });
});

describe('coveredShare', () => {
  it('sums the weight of read items regardless of position', () => {
    expect(coveredShare([2, 1, 1], [false, true, true])).toBe(0.5);
  });

  it('is zero when nothing has weight', () => {
    expect(coveredShare([0], [true])).toBe(0);
  });
});
