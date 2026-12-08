import { describe, expect, it } from 'vitest';
import { parseCsv } from '@koine/corpus';
import { FINDINGS_CSV_HEADER, findingsToCsv, type ExportFinding } from './export.js';

const BASE: ExportFinding = {
  ref: 'MRK 1:1',
  checkType: 'UNTRANSLATED',
  severity: 'HIGH',
  score: 0.98,
  message: 'Draft is identical to the source text.',
  status: 'OPEN',
  reviewNote: null,
  reviewedAt: null,
};

describe('findingsToCsv', () => {
  it('writes a header and one ranked row per finding, in the order given', () => {
    const rows = parseCsv(
      findingsToCsv([BASE, { ...BASE, ref: 'MRK 1:2', status: 'DISMISSED', score: 0.5 }]),
    );
    expect(Object.keys(rows[0] ?? {})).toEqual([...FINDINGS_CSV_HEADER]);
    expect(rows.map((row) => [row['rank'], row['ref'], row['verdict']])).toEqual([
      ['1', 'MRK 1:1', ''],
      ['2', 'MRK 1:2', 'not_worth'],
    ]);
    expect(rows[1]?.['score']).toBe('0.5000');
  });

  it('quotes commas, quotes and newlines so the message round-trips', () => {
    const message = 'Uses "anak", not "putra",\nin this verse.';
    const rows = parseCsv(findingsToCsv([{ ...BASE, message }]));
    expect(rows[0]?.['message']).toBe(message);
  });

  it('defuses cells a spreadsheet would run as a formula', () => {
    const rows = parseCsv(
      findingsToCsv([
        {
          ...BASE,
          status: 'REVIEWED',
          reviewNote: '=HYPERLINK("http://example.test")',
          reviewedAt: new Date('2026-12-08T00:00:00Z'),
        },
      ]),
    );
    expect(rows[0]?.['review_note']).toBe(`'=HYPERLINK("http://example.test")`);
    expect(rows[0]?.['verdict']).toBe('worth');
    expect(rows[0]?.['reviewed_at']).toBe('2026-12-08T00:00:00.000Z');
  });
});
