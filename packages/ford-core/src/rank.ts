/**
 * Donor-language ranking.
 *
 * Adapting an existing translation from a closely related language is the
 * workhorse of low-resource Bible translation, and it is the one approach that
 * gets around the hard finding that models cannot learn a language from a
 * grammar description: it converts a zero-resource language into a
 * one-hop-from-resourced language.
 *
 * Which donor to adapt from is currently expert judgement, made once, early,
 * and hard to revisit. This module makes it a number with a visible
 * breakdown, so a team can compare candidates and a linguist can argue with
 * the reasoning rather than the verdict.
 */

import type {
  DonorComponents,
  DonorRanking,
  LanguageRecord,
  ScriptureStatus,
  WordlistItem,
} from '@koine/types';
import { compareWordlists } from './lexical.js';

/**
 * Component weights.
 *
 * Lexical evidence outweighs genealogy on purpose: two languages can sit in
 * the same subgroup and still be mutually useless for adaptation, and the
 * wordlist is the thing a field team can actually collect to check.
 */
export const DEFAULT_WEIGHTS = {
  treeProximity: 0.25,
  lexicalSimilarity: 0.4,
  scriptMatch: 0.1,
  scriptureWeight: 0.2,
  geoProximity: 0.05,
} as const;

export type Weights = typeof DEFAULT_WEIGHTS;

const SCRIPTURE_VALUE: Record<ScriptureStatus, number> = {
  NONE: 0,
  PORTIONS: 0.4,
  NEW_TESTAMENT: 0.8,
  FULL_BIBLE: 1,
};

/**
 * Dice coefficient over classification paths.
 * Two languages sharing "Austronesian > Malayo-Polynesian > Oceanic" out of
 * four-step paths score 0.75.
 */
export function treeProximity(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  let shared = 0;
  const limit = Math.min(a.length, b.length);
  while (shared < limit && a[shared] === b[shared]) shared++;
  return (2 * shared) / (a.length + b.length);
}

/** Great-circle distance in kilometres. */
export function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371;
  const toRad = (deg: number): number => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Decays to 0.5 at 500 km and approaches 0 by a few thousand. */
export function geoProximity(a: LanguageRecord, b: LanguageRecord): number {
  if (a.latitude === null || a.longitude === null || b.latitude === null || b.longitude === null) {
    return 0.5; // Unknown, so neither rewarded nor punished.
  }
  const km = haversineKm(a.latitude, a.longitude, b.latitude, b.longitude);
  return 500 / (500 + km);
}

export function scriptMatch(a: LanguageRecord, b: LanguageRecord): number {
  if (!a.script || !b.script) return 0.5;
  return a.script === b.script ? 1 : 0;
}

function groupByConcept(items: WordlistItem[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const item of items) {
    // Prefer IPA where present; it removes orthographic noise.
    const form = item.ipa && item.ipa.trim().length > 0 ? item.ipa : item.form;
    const list = map.get(item.conceptKey);
    if (list) list.push(form);
    else map.set(item.conceptKey, [form]);
  }
  return map;
}

export interface ScoreInput {
  target: LanguageRecord;
  donor: LanguageRecord;
  targetWordlist: WordlistItem[];
  donorWordlist: WordlistItem[];
  weights?: Weights;
}

export interface ScoredDonor {
  score: number;
  components: DonorComponents;
  evidenceCount: number;
  rationale: string;
}

/**
 * Score one donor for one target.
 *
 * A donor with no scripture to adapt from scores zero regardless of how
 * closely related it is. There is nothing to copy.
 */
export function scoreDonor(input: ScoreInput): ScoredDonor {
  const { target, donor } = input;
  const weights = input.weights ?? DEFAULT_WEIGHTS;

  const scriptureWeight = SCRIPTURE_VALUE[donor.scriptureStatus];
  const lexical = compareWordlists(
    groupByConcept(input.targetWordlist),
    groupByConcept(input.donorWordlist),
  );

  const components: DonorComponents = {
    treeProximity: Number(treeProximity(target.ancestry, donor.ancestry).toFixed(4)),
    lexicalSimilarity: Number(lexical.meanSimilarity.toFixed(4)),
    scriptMatch: scriptMatch(target, donor),
    scriptureWeight,
    geoProximity: Number(geoProximity(target, donor).toFixed(4)),
    sharedConcepts: lexical.sharedConcepts,
  };

  if (scriptureWeight === 0) {
    return {
      score: 0,
      components,
      evidenceCount: lexical.sharedConcepts,
      rationale: `${donor.name} has no scripture to adapt from.`,
    };
  }

  // Thin wordlist evidence should not let the lexical term swing the result.
  // Below 20 shared concepts its weight is shrunk toward the tree signal.
  const evidenceFactor = Math.min(1, components.sharedConcepts / 20);
  const lexicalTerm = weights.lexicalSimilarity * components.lexicalSimilarity * evidenceFactor;
  const redistributed = weights.lexicalSimilarity * (1 - evidenceFactor);

  const raw =
    (weights.treeProximity + redistributed) * components.treeProximity +
    lexicalTerm +
    weights.scriptMatch * components.scriptMatch +
    weights.scriptureWeight * components.scriptureWeight +
    weights.geoProximity * components.geoProximity;

  // Shrink the score by how much evidence actually backs it.
  //
  // Without this, a language in the same subgroup, same script, same region,
  // with a full Bible and exactly one wordlist entry scores about 0.997 —
  // indistinguishable from a donor verified across a full wordlist. Genealogy
  // is a prior, not a measurement: closely related languages are routinely
  // unusable for adaptation, and the wordlist is the thing that would have
  // caught it. A team reading a ranked list should not have to notice a
  // separate evidence count to avoid being misled by the number they sorted on.
  //
  // This shrinks rather than clamps deliberately. A hard ceiling made every
  // donor for a target with no wordlist collapse onto the same number, which
  // destroyed the ordering that tree proximity and scripture availability
  // still legitimately carry. Scaling caps the confidence while preserving
  // the ranking, so a zero-evidence result is uncertain but not arbitrary.
  const confidence = 0.6 + 0.4 * evidenceFactor;
  const score = Math.min(1, Math.max(0, raw)) * confidence;

  return {
    score: Number(score.toFixed(4)),
    components,
    evidenceCount: lexical.sharedConcepts,
    rationale: buildRationale(donor, components, lexical.cognateRate),
  };
}

function buildRationale(
  donor: LanguageRecord,
  components: DonorComponents,
  cognateRate: number,
): string {
  const parts: string[] = [];

  if (components.treeProximity >= 0.6) parts.push('same subgroup');
  else if (components.treeProximity >= 0.3) parts.push('same family, different subgroup');
  else parts.push('distant genealogically');

  if (components.sharedConcepts >= 20) {
    parts.push(`${Math.round(cognateRate * 100)}% apparent cognates over ${components.sharedConcepts} concepts`);
  } else if (components.sharedConcepts > 0) {
    parts.push(`thin wordlist evidence (${components.sharedConcepts} concepts)`);
  } else {
    parts.push('no wordlist overlap');
  }

  if (components.scriptMatch === 1) parts.push('same script');
  else if (components.scriptMatch === 0) parts.push('different script');

  const scripture =
    components.scriptureWeight === 1
      ? 'full Bible available'
      : components.scriptureWeight >= 0.8
        ? 'New Testament available'
        : 'portions only';
  parts.push(scripture);

  return `${donor.name}: ${parts.join(', ')}.`;
}

export interface RankInput {
  target: LanguageRecord;
  targetWordlist: WordlistItem[];
  candidates: Array<{ language: LanguageRecord; wordlist: WordlistItem[] }>;
  weights?: Weights;
  limit?: number;
  minScore?: number;
}

/** Score every candidate and return the best donors, highest first. */
export function rankDonors(input: RankInput): DonorRanking[] {
  const ranked: DonorRanking[] = [];

  for (const candidate of input.candidates) {
    if (candidate.language.iso === input.target.iso) continue;

    const scored = scoreDonor({
      target: input.target,
      donor: candidate.language,
      targetWordlist: input.targetWordlist,
      donorWordlist: candidate.wordlist,
      ...(input.weights ? { weights: input.weights } : {}),
    });

    if (input.minScore !== undefined && scored.score < input.minScore) continue;

    ranked.push({
      donorIso: candidate.language.iso,
      donorName: candidate.language.name,
      score: scored.score,
      components: scored.components,
      evidenceCount: scored.evidenceCount,
      rationale: scored.rationale,
    });
  }

  ranked.sort((a, b) => b.score - a.score || a.donorName.localeCompare(b.donorName));
  return input.limit ? ranked.slice(0, input.limit) : ranked;
}
