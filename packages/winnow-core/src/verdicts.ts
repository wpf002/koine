/**
 * Human precision: how much of the queue a reviewer judged worth reading.
 *
 * Every precision number elsewhere in this package counts a finding on a
 * deliberately broken verse as correct. That measures the engine against
 * defects it was built to find. This measures it against a person: each
 * finding a reviewer marked worth reading counts for, each one dismissed
 * counts against, and findings nobody has judged count for neither.
 *
 * The status a reviewer sets is the verdict. REVIEWED and FIXED mean the
 * finding was worth their time; DISMISSED means it was not; OPEN means no
 * verdict yet.
 */

import type { CheckType, FindingStatus } from '@koine/types';

export type Verdict = 'worth' | 'not_worth';

export function verdictOf(status: FindingStatus): Verdict | null {
  if (status === 'REVIEWED' || status === 'FIXED') return 'worth';
  if (status === 'DISMISSED') return 'not_worth';
  return null;
}

/** One finding, in queue order. */
export interface JudgedFinding {
  checkType: CheckType;
  status: FindingStatus;
}

export interface PrecisionTally {
  judged: number;
  worth: number;
  /** worth / judged, or null when nothing is judged. */
  precision: number | null;
}

export interface DepthPrecision extends PrecisionTally {
  depth: number;
  /** True when every finding in the first `depth` has a verdict. */
  complete: boolean;
}

export interface HumanPrecision extends PrecisionTally {
  atDepth: DepthPrecision[];
  byCheckType: Array<PrecisionTally & { checkType: CheckType }>;
  /** Judged findings needed before the number means anything (ROADMAP Phase 5). */
  goal: number;
}

/** Queue depths that match the engine's own precision measurements. */
export const HUMAN_PRECISION_DEPTHS: readonly number[] = [50, 100, 200];

/** ROADMAP Phase 5 is done when one consultant has judged at least this many. */
export const HUMAN_PRECISION_GOAL = 200;

function tally(findings: readonly JudgedFinding[]): PrecisionTally {
  let judged = 0;
  let worth = 0;
  for (const finding of findings) {
    const verdict = verdictOf(finding.status);
    if (verdict === null) continue;
    judged++;
    if (verdict === 'worth') worth++;
  }
  return { judged, worth, precision: judged > 0 ? worth / judged : null };
}

export function humanPrecision(queue: readonly JudgedFinding[]): HumanPrecision {
  const atDepth = HUMAN_PRECISION_DEPTHS.filter((depth) => depth <= queue.length).map((depth) => {
    const top = queue.slice(0, depth);
    const counts = tally(top);
    return { depth, ...counts, complete: counts.judged === depth };
  });

  const byType = new Map<CheckType, JudgedFinding[]>();
  for (const finding of queue) {
    const list = byType.get(finding.checkType) ?? [];
    list.push(finding);
    byType.set(finding.checkType, list);
  }
  const byCheckType = [...byType]
    .map(([checkType, findings]) => ({ checkType, ...tally(findings) }))
    .filter((row) => row.judged > 0)
    .sort((a, b) => b.judged - a.judged);

  return { ...tally(queue), atDepth, byCheckType, goal: HUMAN_PRECISION_GOAL };
}
