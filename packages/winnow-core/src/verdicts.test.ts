import { describe, expect, it } from 'vitest';
import type { CheckType, FindingStatus } from '@koine/types';
import { HUMAN_PRECISION_GOAL, humanPrecision, verdictOf } from './verdicts.js';

function queue(statuses: FindingStatus[], checkType: CheckType = 'STRUCTURAL_OMISSION') {
  return statuses.map((status) => ({ checkType, status }));
}

describe('verdictOf', () => {
  it('reads reviewed and fixed as worth reading, dismissed as not, open as no verdict', () => {
    expect(verdictOf('REVIEWED')).toBe('worth');
    expect(verdictOf('FIXED')).toBe('worth');
    expect(verdictOf('DISMISSED')).toBe('not_worth');
    expect(verdictOf('OPEN')).toBeNull();
  });
});

describe('humanPrecision', () => {
  it('counts only judged findings and has no precision before any verdict', () => {
    expect(humanPrecision(queue(['OPEN', 'OPEN'])).precision).toBeNull();
    const result = humanPrecision(queue(['REVIEWED', 'DISMISSED', 'OPEN', 'FIXED']));
    expect(result).toMatchObject({ judged: 3, worth: 2, goal: HUMAN_PRECISION_GOAL });
    expect(result.precision).toBeCloseTo(2 / 3);
  });

  it('reports depth precision only for depths the queue reaches, and whether each is complete', () => {
    const statuses: FindingStatus[] = [
      ...Array<FindingStatus>(40).fill('REVIEWED'),
      ...Array<FindingStatus>(10).fill('DISMISSED'),
      ...Array<FindingStatus>(30).fill('OPEN'),
    ];
    const result = humanPrecision(queue(statuses));
    expect(result.atDepth).toEqual([
      { depth: 50, judged: 50, worth: 40, precision: 0.8, complete: true },
    ]);
  });

  it('splits by check type, busiest first, leaving out types nobody judged', () => {
    const result = humanPrecision([
      ...queue(['DISMISSED', 'DISMISSED'], 'TERM_INCONSISTENCY'),
      ...queue(['REVIEWED'], 'UNTRANSLATED'),
      ...queue(['OPEN'], 'SEMANTIC_DRIFT'),
    ]);
    expect(result.byCheckType).toEqual([
      { checkType: 'TERM_INCONSISTENCY', judged: 2, worth: 0, precision: 0 },
      { checkType: 'UNTRANSLATED', judged: 1, worth: 1, precision: 1 },
    ]);
  });
});
