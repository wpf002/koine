import { describe, expect, it } from 'vitest';
import { parseCsv } from '@koine/corpus';
import {
  FINDINGS_CSV_HEADER,
  findingsToCsv,
  missingJudgedColumns,
  parseJudgedFindings,
  type ExportFinding,
} from './export.js';

const BASE: ExportFinding = {
  id: 'finding-1',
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

describe('parseJudgedFindings', () => {
  it('reads back an exported file a reviewer filled in', () => {
    const exported = parseCsv(
      findingsToCsv([
        BASE,
        { ...BASE, id: 'finding-2', status: 'FIXED' },
        { ...BASE, id: 'finding-3' },
        { ...BASE, id: 'finding-4' },
      ]),
    );
    const filled = exported.map((record, index) => ({
      ...record,
      verdict: ['Worth Reading', 'worth', 'no', ''][index] ?? '',
      review_note: index === 0 ? `'=1+1 is not a formula` : '',
    }));

    const parsed = parseJudgedFindings(filled);
    expect(parsed.judged).toEqual([
      { row: 1, findingId: 'finding-1', status: 'REVIEWED', reviewNote: '=1+1 is not a formula' },
      { row: 2, findingId: 'finding-2', status: 'FIXED', reviewNote: null },
      { row: 3, findingId: 'finding-3', status: 'DISMISSED', reviewNote: null },
    ]);
    expect(parsed.blank).toBe(1);
    expect(parsed.rejected).toEqual([]);
  });

  it('rejects unknown verdicts, missing ids and a finding judged twice, by row', () => {
    const parsed = parseJudgedFindings([
      { finding_id: 'a', verdict: 'maybe' },
      { finding_id: '', verdict: 'yes' },
      { finding_id: 'b', verdict: 'yes' },
      { finding_id: 'b', verdict: 'no' },
    ]);
    expect(parsed.judged.map((row) => row.findingId)).toEqual(['b']);
    expect(parsed.rejected).toEqual([
      { row: 1, reason: 'Unknown verdict "maybe".' },
      { row: 2, reason: 'No finding_id.' },
      { row: 4, reason: 'Finding already judged in row 3.' },
    ]);
  });

  it('names the required columns a file is missing', () => {
    expect(missingJudgedColumns(['rank', 'ref', 'Verdict'])).toEqual(['finding_id']);
    expect(missingJudgedColumns([...FINDINGS_CSV_HEADER])).toEqual([]);
  });
});
