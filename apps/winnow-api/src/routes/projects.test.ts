import { prisma } from '@koine/db';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../server.js';

// A code outside ISO 639-3's assigned range keeps the fixture from colliding
// with seeded languages.
const TEST_ISO = 'qzz';
const DONOR_ISO = 'qzx';

const CORPUS_BASE = 'https://corpus.test';
const CORPUS_FILES: Record<string, string> = {
  'metadata/vref.txt': 'MRK 1:1\nMRK 1:2\nMRK 1:3\n',
  'metadata/translations.csv': [
    'languageCode,translationId,languageNameInEnglish,title,shortTitle,Redistributable,OTverses,NTverses,DCverses',
    'qzx,qzxsrc,Donor,Donor Bible,DB,True,0,3,0',
  ].join('\n'),
  'corpus/qzx-qzxsrc.txt': 'Donor one\nDonor two\nDonor three\n',
  'corpus/qzz-qzzdraft.txt': 'Draft one\n\nDonor three\n',
};

async function stubFetch(url: string) {
  const text = CORPUS_FILES[url.slice(CORPUS_BASE.length + 1)];
  return {
    ok: text !== undefined,
    status: text === undefined ? 404 : 200,
    statusText: text === undefined ? 'Not Found' : 'OK',
    text: async () => text ?? '',
  };
}

const SOURCE = [
  '\\id MRK',
  '\\c 1',
  '\\v 1 The beginning of the good news about Jesus the Messiah, the Son of God.',
  '\\v 2 As it is written in Isaiah the prophet: I will send my messenger ahead of you.',
  '\\v 3 A voice of one calling in the wilderness, prepare the way for the Lord.',
].join('\n');

const DRAFT = [
  '\\id MRK',
  '\\c 1',
  '\\v 1 Permulaan Injil tentang Yesus Kristus, Anak Allah.',
  '\\v 2 Seperti ada tertulis dalam kitab nabi Yesaya: Aku mengutus utusan-Ku mendahului Engkau.',
  '\\v 3 A voice of one calling in the wilderness, prepare the way for the Lord.',
  '\\v 9 Verse with no source.',
].join('\n');

let app: FastifyInstance;
const createdProjects: string[] = [];

beforeAll(async () => {
  app = await buildServer({
    logger: false,
    mlServiceUrl: null,
    corpus: { baseUrl: CORPUS_BASE, cache: 'bypass', fetchImpl: stubFetch },
  });
  for (const iso of [TEST_ISO, DONOR_ISO]) {
    await prisma.language.upsert({
      where: { iso },
      update: {},
      create: { iso, name: `Test ${iso}` },
    });
  }
});

afterAll(async () => {
  // Runs, findings and verses cascade from the project. Matching on the test
  // languages also catches a project a failed assertion never recorded.
  const testIsos = [TEST_ISO, DONOR_ISO];
  await prisma.project.deleteMany({
    where: {
      OR: [
        { id: { in: createdProjects } },
        { targetLang: { iso: { in: testIsos } } },
        { donorLang: { iso: { in: testIsos } } },
      ],
    },
  });
  await prisma.language.deleteMany({ where: { iso: { in: testIsos } } });
  await app.close();
});

async function importProject(overrides: Record<string, unknown> = {}) {
  return app.inject({
    method: 'POST',
    url: '/v1/projects',
    payload: {
      name: 'Import test',
      targetIso: TEST_ISO,
      sourceLabel: 'Test source',
      sourceUsfm: SOURCE,
      draftUsfm: DRAFT,
      ...overrides,
    },
  });
}

describe('POST /v1/projects', () => {
  it('creates a project with paired verses and reports draft-only refs', async () => {
    const response = await importProject();
    expect(response.statusCode).toBe(201);
    const body = response.json();
    createdProjects.push(body.id);
    expect(body).toMatchObject({ verseCount: 3, draftedCount: 3, draftOnly: 1, warnings: [] });

    const verses = await prisma.verse.findMany({
      where: { projectId: body.id },
      orderBy: { ordinal: 'asc' },
      select: { ref: true, draft: true },
    });
    expect(verses.map((verse) => verse.ref)).toEqual(['MRK 1:1', 'MRK 1:2', 'MRK 1:3']);
    expect(verses[0]?.draft).toBe('Permulaan Injil tentang Yesus Kristus, Anak Allah.');
  });

  it('rejects an unknown language', async () => {
    const response = await importProject({ targetIso: 'qzy' });
    expect(response.statusCode).toBe(400);
    expect(response.json().message).toContain('qzy');
  });

  it('rejects unknown fields', async () => {
    const response = await importProject({ extra: true });
    expect(response.statusCode).toBe(400);
  });

  it('rejects a draft that matches no source verse', async () => {
    const response = await importProject({ draftUsfm: '\\id JHN\n\\c 1\n\\v 1 Pada mulanya' });
    expect(response.statusCode).toBe(400);
  });
});

describe('GET /v1/projects/:id/stats', () => {
  it('turns reviewer verdicts into human precision', async () => {
    const imported = (await importProject()).json();
    createdProjects.push(imported.id);
    await app.inject({ method: 'POST', url: `/v1/projects/${imported.id}/runs`, payload: {} });

    const finding = await prisma.finding.findFirstOrThrow({
      where: { run: { projectId: imported.id } },
      select: { id: true },
    });
    const patched = await app.inject({
      method: 'PATCH',
      url: `/v1/findings/${finding.id}`,
      payload: { status: 'DISMISSED' },
    });
    expect(patched.statusCode).toBe(200);

    const stats = (await app.inject({ url: `/v1/projects/${imported.id}/stats` })).json();
    expect(stats.humanPrecision).toMatchObject({ judged: 1, worth: 0, precision: 0, goal: 200 });
  });
});

describe('GET /v1/projects/:id/findings.csv', () => {
  it('downloads the latest run in queue order with verdict columns', async () => {
    const imported = (await importProject()).json();
    createdProjects.push(imported.id);

    const empty = await app.inject({ url: `/v1/projects/${imported.id}/findings.csv` });
    expect(empty.statusCode).toBe(200);
    expect(empty.body.trim().split('\r\n')).toHaveLength(1);

    await app.inject({ method: 'POST', url: `/v1/projects/${imported.id}/runs`, payload: {} });
    const response = await app.inject({ url: `/v1/projects/${imported.id}/findings.csv` });
    expect(response.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(response.headers['content-disposition']).toBe(
      'attachment; filename="Import-test-findings.csv"',
    );
    const [header, first] = response.body.split('\r\n');
    expect(header).toBe(
      'rank,ref,check_type,severity,score,message,status,verdict,review_note,reviewed_at,finding_id',
    );
    expect(first).toMatch(/^1,MRK 1:3,UNTRANSLATED,/);
  });

  it('returns 404 for an unknown project', async () => {
    const response = await app.inject({ url: '/v1/projects/missing/findings.csv' });
    expect(response.statusCode).toBe(404);
  });
});

describe('POST /v1/projects/:id/verdicts', () => {
  async function judgedExport() {
    const imported = (await importProject()).json();
    createdProjects.push(imported.id);
    await app.inject({ method: 'POST', url: `/v1/projects/${imported.id}/runs`, payload: {} });
    const exported = await app.inject({ url: `/v1/projects/${imported.id}/findings.csv` });
    return { projectId: imported.id as string, lines: exported.body.trim().split('\r\n') };
  }

  function withVerdict(line: string, verdict: string): string {
    const cells = line.split(',');
    cells[7] = verdict;
    return cells.join(',');
  }

  it('writes a filled-in export back and counts it toward human precision', async () => {
    const { projectId, lines } = await judgedExport();
    const [header, first, ...rest] = lines;
    const csv = [header, withVerdict(first ?? '', 'Worth Reading'), ...rest, 'x,,,,,,,no,,,'].join(
      '\n',
    );

    const response = await app.inject({
      method: 'POST',
      url: `/v1/projects/${projectId}/verdicts`,
      payload: { csv },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      applied: 1,
      unchanged: 0,
      blank: rest.length,
      rejectedCount: 1,
      rejected: [{ row: rest.length + 2, reason: 'No finding_id.' }],
    });
    expect(response.json().updated[0]).toMatchObject({ status: 'REVIEWED', reviewNote: null });

    const stats = (await app.inject({ url: `/v1/projects/${projectId}/stats` })).json();
    expect(stats.humanPrecision).toMatchObject({ judged: 1, worth: 1, precision: 1 });

    const again = await app.inject({
      method: 'POST',
      url: `/v1/projects/${projectId}/verdicts`,
      payload: { csv },
    });
    expect(again.json()).toMatchObject({ applied: 0, unchanged: 1 });
  });

  it("rejects another project's finding ids", async () => {
    const first = await judgedExport();
    const second = await judgedExport();
    const foreign = withVerdict(second.lines[1] ?? '', 'no');
    const response = await app.inject({
      method: 'POST',
      url: `/v1/projects/${first.projectId}/verdicts`,
      payload: { csv: [first.lines[0], foreign].join('\n') },
    });
    expect(response.json()).toMatchObject({
      applied: 0,
      rejected: [{ row: 1, reason: 'No such finding in this project.' }],
    });
  });

  it('names a missing column', async () => {
    const { projectId } = await judgedExport();
    const response = await app.inject({
      method: 'POST',
      url: `/v1/projects/${projectId}/verdicts`,
      payload: { csv: 'rank,verdict\n1,yes' },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().message).toBe('Missing column: finding_id.');
  });
});

describe('GET /v1/projects/:id/map', () => {
  it('returns chapter lengths and the flagged verses of the latest run', async () => {
    const imported = (await importProject()).json();
    createdProjects.push(imported.id);

    const before = (await app.inject({ url: `/v1/projects/${imported.id}/map` })).json();
    expect(before).toEqual({
      runId: null,
      books: [{ book: 'MRK', chapters: [{ chapter: 1, verses: 3 }] }],
      flagged: [],
    });

    const run = await app.inject({
      method: 'POST',
      url: `/v1/projects/${imported.id}/runs`,
      payload: {},
    });
    expect(run.statusCode).toBe(201);

    const after = (await app.inject({ url: `/v1/projects/${imported.id}/map` })).json();
    const untranslated = after.flagged.find((verse: { ref: string }) => verse.ref === 'MRK 1:3');
    expect(untranslated).toMatchObject({ chapter: 1, verse: 3, open: true });
    expect(untranslated.checkTypes).toContain('UNTRANSLATED');
  });

  it('returns 404 for an unknown project', async () => {
    const response = await app.inject({ url: '/v1/projects/missing/map' });
    expect(response.statusCode).toBe(404);
  });
});

describe('POST /v1/projects/ebible', () => {
  it('starts a source-only project from a Ford donor', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/projects/ebible',
      payload: { name: 'From donor', targetIso: TEST_ISO, donorIso: DONOR_ISO },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json();
    createdProjects.push(body.id);
    expect(body).toMatchObject({
      verseCount: 3,
      draftedCount: 0,
      sourceTranslationId: 'qzx-qzxsrc',
    });

    const detail = (await app.inject({ url: `/v1/projects/${body.id}` })).json();
    expect(detail).toMatchObject({
      sourceLabel: 'DB',
      sourceTranslationId: 'qzx-qzxsrc',
      donorLang: { iso: DONOR_ISO },
    });
  });

  it('pairs two translation ids and keeps only shared verses', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/projects/ebible',
      payload: {
        name: 'Two ids',
        targetIso: TEST_ISO,
        sourceTranslationId: 'qzx-qzxsrc',
        draftTranslationId: 'qzz-qzzdraft',
      },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json();
    createdProjects.push(body.id);
    expect(body).toMatchObject({ verseCount: 2, draftedCount: 2 });
  });

  it('rejects a donor with no corpus translation', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/projects/ebible',
      payload: { name: 'No donor text', targetIso: DONOR_ISO, donorIso: TEST_ISO },
    });
    expect(response.statusCode).toBe(400);
  });

  it('rejects a draft id missing from the corpus', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/projects/ebible',
      payload: {
        name: 'Missing draft',
        targetIso: TEST_ISO,
        sourceTranslationId: 'qzx-qzxsrc',
        draftTranslationId: 'qzz-missing',
      },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().message).toContain('qzz-missing');
  });
});

describe('PUT /v1/projects/:id/draft', () => {
  it('loads a USFM draft into a source-only project', async () => {
    const created = (
      await app.inject({
        method: 'POST',
        url: '/v1/projects/ebible',
        payload: { name: 'Draft later', targetIso: TEST_ISO, donorIso: DONOR_ISO },
      })
    ).json();
    createdProjects.push(created.id);

    const response = await app.inject({
      method: 'PUT',
      url: `/v1/projects/${created.id}/draft`,
      payload: { draftUsfm: '\\id MRK\n\\c 1\n\\v 2 Rasimu mbili\n\\v 7 Extra' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ draftedCount: 1, draftOnly: 1 });

    const verse = await prisma.verse.findFirst({
      where: { projectId: created.id, ref: 'MRK 1:2' },
      select: { draft: true },
    });
    expect(verse?.draft).toBe('Rasimu mbili');
  });

  it('returns 404 for an unknown project', async () => {
    const response = await app.inject({
      method: 'PUT',
      url: '/v1/projects/missing/draft',
      payload: { draftUsfm: '\\id MRK\n\\c 1\n\\v 1 Text' },
    });
    expect(response.statusCode).toBe(404);
  });
});

describe('PUT /v1/projects/:id/revision', () => {
  const usfm = (lines: string[]) => ['\\id MRK', '\\c 1', ...lines].join('\n');
  const verseNumbers = [1, 2, 3, 4, 5, 6, 7, 8];

  it('stores revised verses, and a run flags unrevised verses that keep the old word', async () => {
    const created = (
      await importProject({
        name: 'Revision test',
        sourceUsfm: usfm(verseNumbers.map((n) => `\\v ${n} The people went out ${n}.`)),
        draftUsfm: usfm(verseNumbers.map((n) => `\\v ${n} Orang lama pergi ${n}.`)),
      })
    ).json();
    createdProjects.push(created.id);

    const response = await app.inject({
      method: 'PUT',
      url: `/v1/projects/${created.id}/revision`,
      payload: {
        revisionUsfm: usfm([1, 2, 3, 4, 5].map((n) => `\\v ${n} Orang baru pergi ${n}.`)),
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ revisedCount: 5, revisionOnly: 0 });

    const run = await app.inject({ method: 'POST', url: `/v1/projects/${created.id}/runs` });
    expect(run.statusCode).toBe(201);
    const swaps = await prisma.finding.findMany({
      where: { run: { projectId: created.id }, checkType: 'REVISION_SWAP' },
      select: { verse: { select: { ref: true } }, evidence: true },
    });
    expect(swaps).toHaveLength(1);
    expect(swaps[0]?.verse.ref).toBe('MRK 1:6');
    expect(swaps[0]?.evidence).toMatchObject({ from: 'lama', to: 'baru', rate: 1, pendingCount: 3 });
  });

  it('rejects a revision that matches no verse', async () => {
    const created = (await importProject({ name: 'Revision mismatch' })).json();
    createdProjects.push(created.id);
    const response = await app.inject({
      method: 'PUT',
      url: `/v1/projects/${created.id}/revision`,
      payload: { revisionUsfm: '\\id JHN\n\\c 1\n\\v 1 Pada mulanya' },
    });
    expect(response.statusCode).toBe(400);
  });
});

describe('GET /v1/corpus/translations', () => {
  it('returns the fullest translation for each language that has one', async () => {
    const response = await app.inject({
      url: `/v1/corpus/translations?iso=${DONOR_ISO},${TEST_ISO}`,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      items: [{ iso: DONOR_ISO, id: 'qzx-qzxsrc', title: 'DB', verseCount: 3 }],
    });
  });

  it('rejects a malformed code', async () => {
    const response = await app.inject({ url: '/v1/corpus/translations?iso=indonesian' });
    expect(response.statusCode).toBe(400);
  });
});
