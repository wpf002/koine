/**
 * Elicitation planning: which words to collect first, given limited field time.
 *
 * The planning itself is @koine/ford-core's `planElicitation`, a greedy
 * maximization over a submodular coverage objective. What this route decides
 * is what to feed it, and that is where the honesty problem lives — see
 * `buildFrequencyCorpus` below.
 */

import { prisma } from '@koine/db';
import { ElicitationQuerySchema } from '@koine/types';
import type { ConceptInfo, ConceptOccurrence } from '@koine/ford-core';
import { planElicitation } from '@koine/ford-core';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { loadConceptIndex } from '../lib/concept-index.js';
import { findLanguageByIso } from '../lib/languages.js';

const IsoParams = z.object({ iso: z.string().min(2).max(16) });

/**
 * Where the occurrence data came from.
 *
 *   'corpus-index'             a real verse-by-verse concept index, built by
 *                              `pnpm db:concept-index`. Every number then
 *                              means what its name says.
 *   'frequency-approximation'  no such index exists, so occurrences were
 *                              synthesized from Concept.corpusFrequency. Some
 *                              numbers then do not mean what their names say,
 *                              and the response spells out which.
 */
type ElicitationBasis = 'corpus-index' | 'frequency-approximation';

interface Approximation {
  method: string;
  trustworthy: string[];
  notTrustworthy: string[];
}

export const elicitationRoutes: FastifyPluginAsync = async (app) => {
  app.get('/v1/languages/:iso/elicitation', async (request) => {
    const { iso } = IsoParams.parse(request.params);
    const { budget } = ElicitationQuerySchema.parse(request.query);

    const language = await findLanguageByIso(iso);

    const [concepts, knownRows] = await Promise.all([
      prisma.concept.findMany({
        orderBy: [{ corpusFrequency: 'desc' }, { key: 'asc' }],
        select: { key: true, gloss: true, domain: true, corpusFrequency: true, keyTerm: true },
      }),
      // What this team already has is the language-specific half of the plan:
      // planElicitation excludes known concepts from the list but still counts
      // their coverage, so a language with half a wordlist gets a plan that
      // starts where its wordlist stopped.
      prisma.wordlistEntry.findMany({
        where: { languageId: language.id },
        distinct: ['conceptId'],
        select: { concept: { select: { key: true } } },
      }),
    ]);

    const known = knownRows.map((row: { concept: { key: string } }) => row.concept.key);
    const index = await loadConceptIndex();
    const infos = concepts.map(toConceptInfo);
    const corpus = index
      ? {
          concepts: infos,
          occurrences: index.occurrences,
          verseTokenCounts: index.verseTokenCounts,
        }
      : buildFrequencyCorpus(concepts);

    const plan = planElicitation({
      concepts: corpus.concepts,
      occurrences: corpus.occurrences,
      verseTokenCounts: corpus.verseTokenCounts,
      budget,
      known,
      readabilityThreshold: READABILITY_THRESHOLD,
    });

    const common = {
      languageIso: language.iso,
      languageName: language.name,
      budget,
      conceptsAvailable: concepts.length,
      conceptsAlreadyKnown: known.length,
      tokenCoverage: plan.tokenCoverage,
    };

    if (!index) {
      return {
        ...common,
        basis: FREQUENCY_BASIS,
        approximation: FREQUENCY_APPROXIMATION,
        items: plan.items,
      };
    }

    return {
      ...common,
      basis: INDEX_BASIS,
      source: { translationId: index.translationId, builtAt: index.builtAt.toISOString() },
      readabilityThreshold: READABILITY_THRESHOLD,
      readableVerses: plan.readableVerses,
      totalVerses: plan.totalVerses,
      items: plan.items.map((item) => ({
        ...item,
        verseCount: index.verseCountByConcept.get(item.conceptKey) ?? 0,
      })),
    };
  });
};

const INDEX_BASIS: ElicitationBasis = 'corpus-index';

/** planElicitation's default: a verse counts as readable once 80% of its content tokens are known. */
const READABILITY_THRESHOLD = 0.8;

function toConceptInfo(concept: ConceptRow): ConceptInfo {
  return {
    key: concept.key,
    gloss: concept.gloss,
    domain: concept.domain,
    keyTerm: concept.keyTerm,
  };
}

const FREQUENCY_BASIS: ElicitationBasis = 'frequency-approximation';

const FREQUENCY_APPROXIMATION: Approximation = {
  method:
    'No verse-by-verse concept index is loaded, so each concept was given one synthetic ' +
    'coverage bucket sized by Concept.corpusFrequency. Real concept co-occurrence within ' +
    'verses is therefore not modelled.',
  trustworthy: [
    'The ordering: key terms first, then descending corpus frequency, which is the most a ' +
      'scalar frequency can justify.',
    'marginalCoverage, which is the concept’s corpus frequency.',
    'cumulativeCoverage and tokenCoverage, which are true running shares of total corpus ' +
      'frequency across all concepts.',
    'Exclusion of concepts this language already has wordlist entries for.',
  ],
  notTrustworthy: [
    'newlyReadableVerses, which is 1 for every item because each concept was given its own ' +
      'bucket. It is not a count of verses and must not be shown as one.',
    'Any claim that collecting these N words makes M verses readable. That needs a real ' +
      'corpus index; with one loaded, basis becomes "corpus-index" and this block disappears.',
  ],
};

interface ConceptRow {
  key: string;
  gloss: string;
  domain: string | null;
  corpusFrequency: number;
  keyTerm: boolean;
}

interface FrequencyCorpus {
  concepts: ConceptInfo[];
  occurrences: ConceptOccurrence[];
  verseTokenCounts: Map<string, number>;
}

/**
 * Synthesize the occurrence data planElicitation needs from a scalar frequency.
 *
 * THE PROBLEM. planElicitation's objective is the number of VERSES that cross
 * a readability threshold, which needs to know which concepts appear in which
 * verses. Concept.corpusFrequency is a single number per concept: how often
 * that concept's vocabulary appears anywhere in the source corpus. It says
 * nothing about co-occurrence.
 *
 * WHAT WOULD BE DISHONEST. Manufacturing a plausible verse structure —
 * scattering each concept's tokens across N invented verses — would produce
 * exactly the number a field team most wants ("collect these 200 words and 900
 * verses become readable") and that number would be fiction. The co-occurrence
 * pattern is what drives it, and the co-occurrence pattern would be invented.
 *
 * WHAT THIS DOES INSTEAD. Each concept gets one coverage bucket of its own,
 * sized by its corpus frequency. Under that structure every concept covers
 * exactly one bucket, so the greedy verse-count term is constant and the
 * selection falls through to its documented tie-breaks: key terms first (the
 * boost inside planElicitation), then most tokens unlocked. The plan that
 * comes out is therefore "key terms, then descending corpus frequency" — a
 * defensible plan, derived from the data that actually exists, using the same
 * code path a real corpus index would use.
 *
 * The cost is that `newlyReadableVerses` is 1 for every item and means
 * nothing. That is not hidden: it is named in the response's
 * `approximation.notTrustworthy`, because a caveat a client cannot see is not
 * a caveat.
 *
 * Concepts with zero frequency are dropped rather than given an empty bucket:
 * planElicitation stops as soon as the best remaining pick unlocks no tokens,
 * so they could never be selected anyway.
 */
function buildFrequencyCorpus(concepts: ConceptRow[]): FrequencyCorpus {
  const infos: ConceptInfo[] = [];
  const occurrences: ConceptOccurrence[] = [];
  const verseTokenCounts = new Map<string, number>();

  for (const concept of concepts) {
    if (concept.corpusFrequency <= 0) continue;

    // Prefixed so a bucket can never be mistaken for a USFM verse reference.
    const bucket = `approx:${concept.key}`;

    infos.push(toConceptInfo(concept));
    occurrences.push({
      conceptKey: concept.key,
      verseRef: bucket,
      count: concept.corpusFrequency,
    });
    verseTokenCounts.set(bucket, concept.corpusFrequency);
  }

  return { concepts: infos, occurrences, verseTokenCounts };
}
