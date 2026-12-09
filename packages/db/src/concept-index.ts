/// <reference types="node" />

/**
 * Build Ford's verse-by-verse concept index over an English source Bible.
 *
 *   pnpm db:concept-index                  eng-engwebp, cached under ./data
 *   pnpm db:concept-index eng-engkjv2006   another English translation
 *
 * Ford's elicitation planner needs to know which concepts occur in which
 * verses. Without this index the ford-api falls back to a single scalar
 * frequency per concept and labels its answer `frequency-approximation`. With
 * it, the route reports `corpus-index` and its verse counts are real.
 *
 * The lexicon is ENGLISH_LEXICON from the concept fixtures, so the source must
 * be an English translation. Rebuilding replaces the index for that
 * translation in one transaction, and also writes each concept's real token
 * total to Concept.corpusFrequency in place of the fixture's placeholder.
 */

import {
  ENGLISH_FUNCTION_WORDS,
  buildConceptOccurrences,
  fetchTranslation,
  fetchVref,
  parseAlignedText,
  parseVref,
  summarizeConceptFrequency,
} from '@koine/corpus';

import { ENGLISH_LEXICON } from './fixtures/concepts.js';
import { prisma } from './index.js';

const DEFAULT_SOURCE = 'eng-engwebp';
const INSERT_CHUNK = 5_000;
const TRANSACTION_TIMEOUT_MS = 120_000;

function chunks<T>(rows: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let start = 0; start < rows.length; start += INSERT_CHUNK) {
    out.push(rows.slice(start, start + INSERT_CHUNK));
  }
  return out;
}

async function main(): Promise<void> {
  const translationId = process.argv[2] ?? DEFAULT_SOURCE;
  if (!translationId.startsWith('eng-')) {
    throw new Error(`The concept lexicon is English; ${translationId} is not an English text.`);
  }

  const [vref, source] = await Promise.all([fetchVref(), fetchTranslation(translationId)]);
  const verses = parseAlignedText(parseVref(vref.text), source.text, { label: translationId });
  const result = buildConceptOccurrences(verses, ENGLISH_LEXICON, {
    stopwords: ENGLISH_FUNCTION_WORDS,
  });

  const verseRows = [...result.verseTokenCounts].map(([verseRef, tokenCount]) => ({
    translationId,
    verseRef,
    tokenCount,
  }));
  const occurrenceRows = result.occurrences.map((occurrence) => ({
    translationId,
    conceptKey: occurrence.conceptKey,
    verseRef: occurrence.verseRef,
    count: occurrence.count,
  }));
  const tokenCount = verseRows.reduce((sum, row) => sum + row.tokenCount, 0);
  const frequency = summarizeConceptFrequency(result.occurrences);

  await prisma.$transaction(
    async (tx) => {
      await tx.conceptIndex.deleteMany({ where: { translationId } });
      await tx.conceptIndex.create({
        data: { translationId, verseCount: verseRows.length, tokenCount },
      });
      for (const rows of chunks(verseRows)) await tx.sourceVerseTokens.createMany({ data: rows });
      for (const rows of chunks(occurrenceRows)) {
        await tx.conceptOccurrence.createMany({ data: rows });
      }
      for (const [key, corpusFrequency] of frequency) {
        await tx.concept.updateMany({ where: { key }, data: { corpusFrequency } });
      }
    },
    { timeout: TRANSACTION_TIMEOUT_MS },
  );

  console.log(
    `${translationId}: ${verseRows.length} verses, ${tokenCount} content tokens, ` +
      `${occurrenceRows.length} concept occurrences across ${frequency.size} concepts.`,
  );
  if (result.unusedConcepts.length > 0) {
    console.log(`Concepts with no match: ${result.unusedConcepts.join(', ')}`);
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
