import { prisma } from '@koine/db';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../server.js';

// Codes in ISO 639-3's local-use range, so the fixtures never collide with a
// real language. The forms are placeholders, not linguistic data.
const TARGET_ISO = 'qzv';
const DONOR_ISO = 'qzw';
const TEST_ISOS = [TARGET_ISO, DONOR_ISO];
// Created here rather than read from the seed, so the test runs on an empty database.
const WATER = 'test_qzv_water';
const FIRE = 'test_qzv_fire';
const TEST_CONCEPTS = [WATER, FIRE];
const TEST_FREQUENCY = 10;

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildServer({ logger: false });
  await prisma.language.deleteMany({ where: { iso: { in: TEST_ISOS } } });
  await prisma.concept.deleteMany({ where: { key: { in: TEST_CONCEPTS } } });
  await prisma.concept.createMany({
    data: TEST_CONCEPTS.map((key) => ({ key, gloss: key, corpusFrequency: TEST_FREQUENCY })),
  });
  await prisma.language.create({ data: { iso: TARGET_ISO, name: 'Test target' } });
  const donor = await prisma.language.create({
    data: { iso: DONOR_ISO, name: 'Test donor', scriptureStatus: 'FULL_BIBLE' },
  });
  const concepts = await prisma.concept.findMany({
    where: { key: { in: TEST_CONCEPTS } },
    select: { id: true, key: true },
  });
  await prisma.wordlistEntry.createMany({
    data: concepts.map((concept) => ({
      languageId: donor.id,
      conceptId: concept.id,
      form: concept.key === WATER ? 'testwater' : 'testfire',
    })),
  });
});

afterAll(async () => {
  await prisma.language.deleteMany({ where: { iso: { in: TEST_ISOS } } });
  await prisma.concept.deleteMany({ where: { key: { in: TEST_CONCEPTS } } });
  await app.close();
});

function upload(csv: string) {
  return app.inject({
    method: 'POST',
    url: `/v1/languages/${TARGET_ISO}/wordlist`,
    payload: { csv },
  });
}

describe('POST /v1/languages/:iso/wordlist', () => {
  it('imports valid rows, reports rejected ones and refreshes the donor cache', async () => {
    const response = await upload(
      [
        'concept,form,ipa',
        `${WATER},testwater,`,
        `${FIRE},testfire,`,
        'banana,x,',
        `${FIRE},testfire,`,
      ].join('\n'),
    );
    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body).toMatchObject({ imported: 2, duplicates: 1, rejectedCount: 1 });
    expect(body.rejected[0]).toEqual({ row: 3, reason: 'Unknown concept "banana".' });

    const candidate = await prisma.donorCandidate.findFirst({
      where: { target: { iso: TARGET_ISO }, donor: { iso: DONOR_ISO } },
    });
    expect(candidate?.evidenceCount).toBe(2);
  });

  it('counts a repeated upload as already present', async () => {
    const response = await upload(`concept,form\n${WATER},testwater`);
    expect(response.json()).toMatchObject({ imported: 0, alreadyPresent: 1 });
  });

  it('names a missing column', async () => {
    const response = await upload(`concept,gloss\n${WATER},x`);
    expect(response.statusCode).toBe(400);
    expect(response.json().message).toBe('Missing column: form.');
  });

  it('feeds the uploaded concepts into the elicitation plan as known', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/v1/languages/${TARGET_ISO}/elicitation?budget=10`,
    });
    const body = response.json();
    expect(body.conceptsAlreadyKnown).toBe(2);
    expect(body.items.map((item: { conceptKey: string }) => item.conceptKey)).not.toContain(WATER);
  });
});
