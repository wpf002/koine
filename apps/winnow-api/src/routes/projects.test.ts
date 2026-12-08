import { prisma } from '@koine/db';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../server.js';

// A code outside ISO 639-3's assigned range keeps the fixture from colliding
// with seeded languages.
const TEST_ISO = 'qzz';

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
  app = await buildServer({ logger: false, mlServiceUrl: null });
  await prisma.language.upsert({
    where: { iso: TEST_ISO },
    update: {},
    create: { iso: TEST_ISO, name: 'Test Language' },
  });
});

afterAll(async () => {
  await prisma.finding.deleteMany({ where: { run: { projectId: { in: createdProjects } } } });
  await prisma.checkRun.deleteMany({ where: { projectId: { in: createdProjects } } });
  await prisma.project.deleteMany({ where: { id: { in: createdProjects } } });
  await prisma.language.delete({ where: { iso: TEST_ISO } });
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
