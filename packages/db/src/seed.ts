/// <reference types="node" />

/**
 * Seed the demo dataset.
 *
 *   pnpm db:seed
 *
 * The goal is a database you can open and immediately see both products
 * working: Ford ranking donor languages for a real language that has no
 * scripture, and Winnow producing a review queue whose top nine rows are nine
 * genuinely different kinds of problem. Everything it inserts is described in
 * ./fixtures — including, for the Winnow project, exactly which verses were
 * broken on purpose and why.
 *
 * IDEMPOTENCE
 *
 * Re-running this is safe. It deletes precisely the rows it owns — the demo
 * project by name, the languages by ISO code, the concepts by key — and then
 * inserts them again, all inside one transaction. It does not truncate tables,
 * so a database that also holds real data keeps it; and because the deletes and
 * the inserts share a transaction, a failure halfway through leaves the
 * database as it was rather than half-seeded.
 *
 * Deleting a Language cascades to its wordlist entries and donor candidates,
 * and deleting a Project cascades to its verses, terms, runs and findings, so
 * the delete list below is shorter than the schema might suggest. The one
 * ordering constraint that matters: Project.targetLang has no cascade, so the
 * project must go before the languages it points at.
 */

import { prisma } from './index.js';

import { CONCEPTS, CONCEPT_KEYS, WORDLIST_ROWS } from './fixtures/concepts.js';
import { DEMO_TARGET_ISO, LANGUAGE_ISOS, LANGUAGES } from './fixtures/languages.js';
import {
  DEMO_PROJECT,
  DEMO_TERMS,
  DEMO_VERSE_ROWS,
  PLANTED_DEFECTS,
} from './fixtures/winnow-demo.js';

interface SeedSummary {
  languages: number;
  concepts: number;
  wordlistEntries: number;
  skippedWordlistEntries: string[];
  verses: number;
  terms: number;
  projectId: string;
}

async function seed(): Promise<SeedSummary> {
  return prisma.$transaction(
    async (tx) => {
      // ---------------------------------------------------------------------
      // Clear what this seed owns, oldest dependency last.
      // ---------------------------------------------------------------------

      // The project first: it references a Language without a cascade, so it
      // would otherwise block the language delete below.
      await tx.project.deleteMany({ where: { name: DEMO_PROJECT.name } });

      // Explicit rather than relying on the Language cascade, so that a
      // candidate computed against a demo language from either direction goes
      // even if that language is not itself part of this fixture any more.
      await tx.donorCandidate.deleteMany({
        where: {
          OR: [
            { target: { iso: { in: [...LANGUAGE_ISOS] } } },
            { donor: { iso: { in: [...LANGUAGE_ISOS] } } },
          ],
        },
      });

      await tx.wordlistEntry.deleteMany({
        where: {
          OR: [
            { language: { iso: { in: [...LANGUAGE_ISOS] } } },
            { concept: { key: { in: [...CONCEPT_KEYS] } } },
          ],
        },
      });

      await tx.concept.deleteMany({ where: { key: { in: [...CONCEPT_KEYS] } } });
      await tx.language.deleteMany({ where: { iso: { in: [...LANGUAGE_ISOS] } } });

      // ---------------------------------------------------------------------
      // Languages
      // ---------------------------------------------------------------------

      const languages = await tx.language.createMany({
        data: LANGUAGES.map((language) => ({
          iso: language.iso,
          glottocode: language.glottocode,
          name: language.name,
          autonym: language.autonym,
          family: language.family,
          ancestry: language.ancestry,
          script: language.script,
          region: language.region,
          country: language.country,
          latitude: language.latitude,
          longitude: language.longitude,
          speakers: language.speakers,
          scriptureStatus: language.scriptureStatus,
          scriptureSource: language.scriptureSource,
        })),
      });

      const languageIdByIso = new Map(
        (
          await tx.language.findMany({
            where: { iso: { in: [...LANGUAGE_ISOS] } },
            select: { id: true, iso: true },
          })
        ).map((row) => [row.iso, row.id] as const),
      );

      // ---------------------------------------------------------------------
      // Concepts and wordlist
      // ---------------------------------------------------------------------

      const concepts = await tx.concept.createMany({
        data: CONCEPTS.map((concept) => ({
          key: concept.key,
          gloss: concept.gloss,
          domain: concept.domain,
          corpusFrequency: concept.corpusFrequency,
          keyTerm: concept.keyTerm,
        })),
      });

      const conceptIdByKey = new Map(
        (
          await tx.concept.findMany({
            where: { key: { in: [...CONCEPT_KEYS] } },
            select: { id: true, key: true },
          })
        ).map((row) => [row.key, row.id] as const),
      );

      // A wordlist row whose language is not in this fixture is skipped rather
      // than failing the seed: the wordlist is the part most likely to be
      // extended by hand, and a typo there should cost one row, not the run.
      const skippedWordlistEntries: string[] = [];
      const wordlistData: Array<{
        languageId: string;
        conceptId: string;
        form: string;
        source: string;
      }> = [];

      for (const row of WORDLIST_ROWS) {
        const languageId = languageIdByIso.get(row.iso);
        const conceptId = conceptIdByKey.get(row.conceptKey);
        if (!languageId || !conceptId) {
          skippedWordlistEntries.push(`${row.iso}/${row.conceptKey}`);
          continue;
        }
        wordlistData.push({ languageId, conceptId, form: row.form, source: row.source });
      }

      const wordlistEntries = await tx.wordlistEntry.createMany({ data: wordlistData });

      // ---------------------------------------------------------------------
      // Winnow demo project
      // ---------------------------------------------------------------------

      const targetLangId = languageIdByIso.get(DEMO_PROJECT.targetLangIso);
      if (!targetLangId) {
        throw new Error(
          `The demo project targets "${DEMO_PROJECT.targetLangIso}", which is not in the language fixture.`,
        );
      }

      const project = await tx.project.create({
        data: {
          name: DEMO_PROJECT.name,
          sourceLabel: DEMO_PROJECT.sourceLabel,
          targetLangId,
          verses: {
            create: DEMO_VERSE_ROWS.map((verse) => ({
              ref: verse.ref,
              book: verse.book,
              chapter: verse.chapter,
              verse: verse.verse,
              ordinal: verse.ordinal,
              source: verse.source,
              draft: verse.draft,
              // No back-translations in the demo, so the semantic drift check
              // has nothing to score and correctly stays silent.
              backTrans: null,
            })),
          },
          terms: {
            create: DEMO_TERMS.map((term) => ({
              sourceLemma: term.sourceLemma,
              gloss: term.gloss,
              approved: term.approved,
              rejected: term.rejected,
            })),
          },
        },
        select: { id: true },
      });

      return {
        languages: languages.count,
        concepts: concepts.count,
        wordlistEntries: wordlistEntries.count,
        skippedWordlistEntries,
        verses: DEMO_VERSE_ROWS.length,
        terms: DEMO_TERMS.length,
        projectId: project.id,
      };
    },
    // The nested project create alone is 69 rows; the default 5s interactive
    // transaction budget is uncomfortably close on a cold database.
    { timeout: 60_000, maxWait: 15_000 },
  );
}

function report(summary: SeedSummary): void {
  const target = LANGUAGES.find((l) => l.iso === DEMO_TARGET_ISO);
  const keyTerms = CONCEPTS.filter((c) => c.keyTerm).length;
  const withScripture = LANGUAGES.filter((l) => l.scriptureStatus !== 'NONE').length;

  console.log('Seeded the Koine demo dataset.');
  console.log('');
  console.log(`  languages          ${summary.languages} (${withScripture} with scripture)`);
  console.log(`  concepts           ${summary.concepts} (${keyTerms} key terms)`);
  console.log(`  wordlist entries   ${summary.wordlistEntries}`);
  if (summary.skippedWordlistEntries.length > 0) {
    console.warn(
      `  skipped wordlist   ${summary.skippedWordlistEntries.length}: ${summary.skippedWordlistEntries.join(', ')}`,
    );
  }
  console.log('');
  console.log(`  project            ${DEMO_PROJECT.name}`);
  console.log(`  verses             ${summary.verses}`);
  console.log(`  key term entries   ${summary.terms}`);
  console.log('');
  console.log(`  Ford target        ${target?.name ?? DEMO_TARGET_ISO} (${DEMO_TARGET_ISO}), no scripture`);
  console.log(`  planted defects    ${PLANTED_DEFECTS.length}, one per deterministic check:`);
  for (const defect of PLANTED_DEFECTS) {
    console.log(`      ${defect.ref.padEnd(9)} ${defect.defect}`);
  }
  console.log('');
  console.log('  Run a check over the project to see them come back ranked.');
}

async function main(): Promise<void> {
  const started = Date.now();
  const summary = await seed();
  report(summary);
  console.log(`\nDone in ${((Date.now() - started) / 1000).toFixed(1)}s.`);
}

main()
  .catch((error: unknown) => {
    console.error('Seed failed. The database was left unchanged.');
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
