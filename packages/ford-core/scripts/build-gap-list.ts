/**
 * Build the language gap list and rank a donor Bible for every language in it.
 *
 * Usage:
 *   pnpm --filter @koine/ford-core exec tsx scripts/build-gap-list.ts
 *
 * Inputs, all fetched live and cached under KOINE_DATA_DIR:
 *   Glottolog CLDF   languages.csv + values.csv  (classification, ~7,800 languages)
 *   eBible corpus    metadata/translations.csv   (~1,350 published translations)
 *
 * Outputs, written to data/:
 *   gap-languages.csv    every language with no translation in the public corpus
 *   donor-rankings.csv   the five best Bibles to adapt from, per gap language
 *   gap-summary.json     counts by region and family
 *
 * WHAT THIS IS NOT
 *
 * "No translation in the public eBible corpus" is not the same as "no Bible".
 * Some translations exist but are not openly licensed, so they are absent from
 * the corpus and their languages appear here wrongly. This list is therefore
 * an over-estimate of the real gap, which Wycliffe put at 535 languages in
 * mid-2026. Treat it as a starting set to be narrowed against an
 * organization's own records, not as an authority.
 *
 * Scores here also carry no wordlist evidence, because none exists publicly
 * for most of these languages. Ford caps confidence accordingly: every score
 * below is multiplied by 0.6. The ranking is still meaningful; the absolute
 * numbers are deliberately not. Collecting a 40-concept wordlist is what
 * turns a 0.5 into a defensible 0.9, and that is the point of the elicitation
 * planner.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

import { rankDonors } from '../src/rank.js';
import type { LanguageRecord, ScriptureStatus } from '@koine/types';

const GLOTTOLOG_BASE = 'https://raw.githubusercontent.com/glottolog/glottolog-cldf/master/cldf';
const EBIBLE_META = 'https://raw.githubusercontent.com/BibleNLP/ebible-corpus/main/metadata';

const DATA_DIR = process.env['KOINE_DATA_DIR'] ?? './data';
const CACHE = path.join(DATA_DIR, 'cache');

async function cached(url: string, name: string): Promise<string> {
  await mkdir(CACHE, { recursive: true });
  const file = path.join(CACHE, name);
  if (existsSync(file)) return readFile(file, 'utf8');

  process.stdout.write(`fetching ${name} ... `);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${response.statusText} for ${url}`);
  const text = await response.text();
  if (text.trim().length === 0) throw new Error(`empty body for ${url}`);
  await writeFile(file, text, 'utf8');
  console.log(`${(text.length / 1e6).toFixed(1)} MB`);
  return text;
}

/** Minimal RFC 4180 reader. The inputs are well-formed but do contain quoted commas. */
function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (c !== '\r') field += c;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const header = (rows.shift() ?? []).map((h) => h.replace(/^﻿/, '').replace(/^"|"$/g, ''));
  return rows
    .filter((r) => r.length >= header.length - 1 && r.some((v) => v.length > 0))
    .map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

const num = (v: string): number | null => {
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

async function main(): Promise<void> {
  const [glottoText, valuesText, translationsText] = await Promise.all([
    cached(`${GLOTTOLOG_BASE}/languages.csv`, 'glottolog-languages.csv'),
    cached(`${GLOTTOLOG_BASE}/values.csv`, 'glottolog-values.csv'),
    cached(`${EBIBLE_META}/translations.csv`, 'ebible-translations.csv'),
  ]);

  // --- classification paths ------------------------------------------------
  const ancestry = new Map<string, string[]>();
  for (const row of parseCsv(valuesText)) {
    if (row['Parameter_ID'] !== 'classification') continue;
    const value = row['Value'] ?? '';
    ancestry.set(row['Language_ID'] ?? '', value.length > 0 ? value.split('/') : []);
  }
  console.log(`classification paths: ${ancestry.size}`);

  // --- Glottolog languages -------------------------------------------------
  interface GlottoLang {
    glottocode: string;
    iso: string;
    name: string;
    macroarea: string;
    countries: string;
    latitude: number | null;
    longitude: number | null;
    family: string;
    ancestry: string[];
  }

  const familyName = new Map<string, string>();
  const rawGlotto = parseCsv(glottoText);
  for (const r of rawGlotto) {
    if (r['Level'] === 'family') familyName.set(r['Glottocode'] ?? '', r['Name'] ?? '');
  }

  // Glottolog's "Bookkeeping" family is its bucket for codes that turned out
  // not to be languages (duplicates, spurious entries, reassignments). Sign
  // languages are real, but translating into one is a video problem, not a
  // text one, and nothing in this repo addresses it. Both are excluded, and
  // the counts are reported so the exclusion is visible rather than silent.
  const EXCLUDED_FAMILIES = new Set(['Bookkeeping', 'Sign Language']);
  const excluded = new Map<string, number>();

  const languages: GlottoLang[] = [];
  for (const r of rawGlotto) {
    if (r['Level'] !== 'language') continue;
    const iso = (r['ISO639P3code'] ?? '').trim();
    if (iso.length !== 3) continue; // No ISO code means nothing to join on.

    const fam = familyName.get(r['Family_ID'] ?? '') ?? '';
    if (EXCLUDED_FAMILIES.has(fam)) {
      excluded.set(fam, (excluded.get(fam) ?? 0) + 1);
      continue;
    }
    const glottocode = r['Glottocode'] ?? '';
    languages.push({
      glottocode,
      iso,
      name: r['Name'] ?? '',
      macroarea: r['Macroarea'] ?? '',
      countries: r['Countries'] ?? '',
      latitude: num(r['Latitude'] ?? ''),
      longitude: num(r['Longitude'] ?? ''),
      family: familyName.get(r['Family_ID'] ?? '') ?? (r['Is_Isolate'] === 'True' ? 'Isolate' : ''),
      ancestry: ancestry.get(glottocode) ?? [],
    });
  }
  console.log(`Glottolog languages with an ISO 639-3 code: ${languages.length}`);
  for (const [fam, n] of excluded) console.log(`  excluded ${n} in "${fam}"`);

  // --- eBible coverage -----------------------------------------------------
  // Best status per language code: a language counts as covered by its most
  // complete translation, since that is what a team would adapt from.
  const STATUS_RANK: Record<ScriptureStatus, number> = {
    NONE: 0,
    PORTIONS: 1,
    NEW_TESTAMENT: 2,
    FULL_BIBLE: 3,
  };

  interface Coverage {
    status: ScriptureStatus;
    translationId: string;
    script: string;
    otVerses: number;
    ntVerses: number;
  }

  const coverage = new Map<string, Coverage>();
  for (const r of parseCsv(translationsText)) {
    const code = (r['languageCode'] ?? '').trim();
    if (code.length !== 3) continue;
    const ot = Number.parseInt(r['OTverses'] || '0', 10) || 0;
    const nt = Number.parseInt(r['NTverses'] || '0', 10) || 0;
    if (ot + nt === 0) continue;

    // A "full Bible" needs most of both testaments, not a token presence.
    const status: ScriptureStatus =
      ot > 20000 && nt > 7000 ? 'FULL_BIBLE' : nt > 7000 ? 'NEW_TESTAMENT' : 'PORTIONS';

    const existing = coverage.get(code);
    if (!existing || STATUS_RANK[status] > STATUS_RANK[existing.status]) {
      coverage.set(code, {
        status,
        translationId: r['translationId'] ?? '',
        script: r['script'] || r['inScript'] || '',
        otVerses: ot,
        ntVerses: nt,
      });
    }
  }
  console.log(`languages with a translation in the public corpus: ${coverage.size}`);

  // --- split ---------------------------------------------------------------
  const toRecord = (l: GlottoLang, cov?: Coverage): LanguageRecord => ({
    id: l.glottocode,
    iso: l.iso,
    name: l.name,
    family: l.family || null,
    ancestry: l.ancestry,
    script: cov?.script || null,
    latitude: l.latitude,
    longitude: l.longitude,
    scriptureStatus: cov?.status ?? 'NONE',
    scriptureSource: cov?.translationId ?? null,
  });

  const gap: GlottoLang[] = [];
  const donors: Array<{ language: LanguageRecord; wordlist: never[] }> = [];

  for (const l of languages) {
    const cov = coverage.get(l.iso);
    if (cov) donors.push({ language: toRecord(l, cov), wordlist: [] });
    else gap.push(l);
  }

  console.log(`\nGAP: ${gap.length} languages with no translation in the public corpus`);
  console.log(`DONORS: ${donors.length} languages that could be adapted from`);

  // --- summaries -----------------------------------------------------------
  const tally = (items: string[]): Array<[string, number]> => {
    const counts = new Map<string, number>();
    for (const i of items) counts.set(i || '(unknown)', (counts.get(i || '(unknown)') ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
  };

  const byArea = tally(gap.map((g) => g.macroarea));
  const byFamily = tally(gap.map((g) => g.family));
  const byCountry = tally(gap.flatMap((g) => g.countries.split(';').map((c) => c.trim()).filter(Boolean)));

  console.log('\nby region:');
  for (const [k, n] of byArea) console.log(`  ${k.padEnd(22)} ${n}`);
  console.log('\nten largest families in the gap:');
  for (const [k, n] of byFamily.slice(0, 10)) console.log(`  ${k.padEnd(28)} ${n}`);
  console.log('\nten countries with the most gap languages:');
  for (const [k, n] of byCountry.slice(0, 10)) console.log(`  ${k.padEnd(28)} ${n}`);

  // --- rank donors ---------------------------------------------------------
  // Candidates are pre-bucketed by top-level family, because a donor from a
  // different family scores near zero on tree proximity and cannot win. That
  // turns an 7k x 1.3k comparison into something that runs in seconds.
  const donorsByFamily = new Map<string, typeof donors>();
  for (const d of donors) {
    const root = d.language.ancestry[0] ?? '(none)';
    const list = donorsByFamily.get(root);
    if (list) list.push(d);
    else donorsByFamily.set(root, [d]);
  }

  console.log('\nranking donors...');
  const started = Date.now();
  const rows: string[] = [
    'target_iso,target_name,target_family,macroarea,rank,donor_iso,donor_name,donor_translation,donor_status,score,tree_proximity,rationale',
  ];
  let withCandidate = 0;
  let noCandidate = 0;

  for (const g of gap) {
    const root = g.ancestry[0];
    const pool = root ? (donorsByFamily.get(root) ?? []) : [];
    if (pool.length === 0) {
      noCandidate++;
      continue;
    }

    const ranked = rankDonors({
      target: toRecord(g),
      targetWordlist: [],
      candidates: pool,
      limit: 5,
    });
    if (ranked.length === 0) {
      noCandidate++;
      continue;
    }
    withCandidate++;

    ranked.forEach((r, i) => {
      const donor = pool.find((d) => d.language.iso === r.donorIso)!.language;
      const esc = (s: string): string => `"${String(s).replace(/"/g, '""')}"`;
      rows.push(
        [
          g.iso,
          esc(g.name),
          esc(g.family),
          g.macroarea,
          i + 1,
          r.donorIso,
          esc(r.donorName),
          donor.scriptureSource ?? '',
          donor.scriptureStatus,
          r.score.toFixed(4),
          r.components.treeProximity.toFixed(4),
          esc(r.rationale),
        ].join(','),
      );
    });
  }

  console.log(`ranked in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  console.log(`  gap languages with at least one in-family donor: ${withCandidate}`);
  console.log(`  gap languages with none (isolates, or family has no Bible): ${noCandidate}`);

  // --- write ---------------------------------------------------------------
  await mkdir(DATA_DIR, { recursive: true });

  const gapRows = ['iso,glottocode,name,family,macroarea,countries,latitude,longitude,ancestry_depth'];
  for (const g of gap) {
    const esc = (s: string): string => `"${String(s).replace(/"/g, '""')}"`;
    gapRows.push(
      [g.iso, g.glottocode, esc(g.name), esc(g.family), g.macroarea, esc(g.countries), g.latitude ?? '', g.longitude ?? '', g.ancestry.length].join(','),
    );
  }
  await writeFile(path.join(DATA_DIR, 'gap-languages.csv'), gapRows.join('\n') + '\n');
  await writeFile(path.join(DATA_DIR, 'donor-rankings.csv'), rows.join('\n') + '\n');
  await writeFile(
    path.join(DATA_DIR, 'gap-summary.json'),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString().slice(0, 10),
        caveat:
          'Absence from the public eBible corpus is not absence of a Bible. This over-estimates the real gap, which Wycliffe put at 535 languages in mid-2026.',
        glottologLanguages: languages.length,
        languagesWithCorpusTranslation: coverage.size,
        gapLanguages: gap.length,
        gapWithInFamilyDonor: withCandidate,
        gapWithoutDonor: noCandidate,
        excludedFromGap: Object.fromEntries(excluded),
        byMacroarea: Object.fromEntries(byArea),
        byFamilyTop25: Object.fromEntries(byFamily.slice(0, 25)),
        byCountryTop25: Object.fromEntries(byCountry.slice(0, 25)),
      },
      null,
      2,
    ),
  );

  console.log(`\nwrote ${DATA_DIR}/gap-languages.csv (${gap.length} rows)`);
  console.log(`wrote ${DATA_DIR}/donor-rankings.csv (${rows.length - 1} rows)`);
  console.log(`wrote ${DATA_DIR}/gap-summary.json`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
