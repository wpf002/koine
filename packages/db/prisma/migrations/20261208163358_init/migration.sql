-- CreateEnum
CREATE TYPE "ScriptureStatus" AS ENUM ('NONE', 'PORTIONS', 'NEW_TESTAMENT', 'FULL_BIBLE');

-- CreateEnum
CREATE TYPE "RunStatus" AS ENUM ('RUNNING', 'COMPLETE', 'FAILED');

-- CreateEnum
CREATE TYPE "CheckType" AS ENUM ('TERM_INCONSISTENCY', 'TERM_REJECTED', 'PARALLEL_PASSAGE_MISMATCH', 'STRUCTURAL_OMISSION', 'STRUCTURAL_ADDITION', 'UNTRANSLATED', 'ENCODING', 'SEMANTIC_DRIFT');

-- CreateEnum
CREATE TYPE "Severity" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "FindingStatus" AS ENUM ('OPEN', 'REVIEWED', 'DISMISSED', 'FIXED');

-- CreateTable
CREATE TABLE "languages" (
    "id" TEXT NOT NULL,
    "iso" TEXT NOT NULL,
    "glottocode" TEXT,
    "name" TEXT NOT NULL,
    "autonym" TEXT,
    "family" TEXT,
    "ancestry" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "script" TEXT,
    "region" TEXT,
    "country" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "speakers" INTEGER,
    "scriptureStatus" "ScriptureStatus" NOT NULL DEFAULT 'NONE',
    "scriptureSource" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "languages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "concepts" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "gloss" TEXT NOT NULL,
    "domain" TEXT,
    "corpusFrequency" INTEGER NOT NULL DEFAULT 0,
    "keyTerm" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "concepts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wordlist_entries" (
    "id" TEXT NOT NULL,
    "languageId" TEXT NOT NULL,
    "conceptId" TEXT NOT NULL,
    "form" TEXT NOT NULL,
    "ipa" TEXT,
    "source" TEXT,

    CONSTRAINT "wordlist_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "donor_candidates" (
    "id" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "donorId" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "components" JSONB NOT NULL,
    "evidenceCount" INTEGER NOT NULL DEFAULT 0,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "donor_candidates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projects" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "targetLangId" TEXT NOT NULL,
    "sourceLabel" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verses" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "book" TEXT NOT NULL,
    "chapter" INTEGER NOT NULL,
    "verse" INTEGER NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "draft" TEXT,
    "backTrans" TEXT,

    CONSTRAINT "verses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "term_entries" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "sourceLemma" TEXT NOT NULL,
    "gloss" TEXT,
    "approved" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "rejected" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "term_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "check_runs" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "status" "RunStatus" NOT NULL DEFAULT 'RUNNING',
    "checksRun" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "verseCount" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "check_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "findings" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "verseId" TEXT NOT NULL,
    "checkType" "CheckType" NOT NULL,
    "severity" "Severity" NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "message" TEXT NOT NULL,
    "evidence" JSONB NOT NULL,
    "status" "FindingStatus" NOT NULL DEFAULT 'OPEN',
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "findings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "languages_iso_key" ON "languages"("iso");

-- CreateIndex
CREATE UNIQUE INDEX "languages_glottocode_key" ON "languages"("glottocode");

-- CreateIndex
CREATE INDEX "languages_scriptureStatus_idx" ON "languages"("scriptureStatus");

-- CreateIndex
CREATE INDEX "languages_family_idx" ON "languages"("family");

-- CreateIndex
CREATE UNIQUE INDEX "concepts_key_key" ON "concepts"("key");

-- CreateIndex
CREATE INDEX "concepts_corpusFrequency_idx" ON "concepts"("corpusFrequency");

-- CreateIndex
CREATE INDEX "wordlist_entries_conceptId_idx" ON "wordlist_entries"("conceptId");

-- CreateIndex
CREATE INDEX "wordlist_entries_languageId_idx" ON "wordlist_entries"("languageId");

-- CreateIndex
CREATE UNIQUE INDEX "wordlist_entries_languageId_conceptId_form_key" ON "wordlist_entries"("languageId", "conceptId", "form");

-- CreateIndex
CREATE INDEX "donor_candidates_targetId_score_idx" ON "donor_candidates"("targetId", "score" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "donor_candidates_targetId_donorId_key" ON "donor_candidates"("targetId", "donorId");

-- CreateIndex
CREATE INDEX "projects_targetLangId_idx" ON "projects"("targetLangId");

-- CreateIndex
CREATE INDEX "verses_projectId_ordinal_idx" ON "verses"("projectId", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "verses_projectId_ref_key" ON "verses"("projectId", "ref");

-- CreateIndex
CREATE UNIQUE INDEX "term_entries_projectId_sourceLemma_key" ON "term_entries"("projectId", "sourceLemma");

-- CreateIndex
CREATE INDEX "check_runs_projectId_startedAt_idx" ON "check_runs"("projectId", "startedAt" DESC);

-- CreateIndex
CREATE INDEX "findings_runId_score_idx" ON "findings"("runId", "score" DESC);

-- CreateIndex
CREATE INDEX "findings_runId_status_idx" ON "findings"("runId", "status");

-- CreateIndex
CREATE INDEX "findings_verseId_idx" ON "findings"("verseId");

-- AddForeignKey
ALTER TABLE "wordlist_entries" ADD CONSTRAINT "wordlist_entries_languageId_fkey" FOREIGN KEY ("languageId") REFERENCES "languages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wordlist_entries" ADD CONSTRAINT "wordlist_entries_conceptId_fkey" FOREIGN KEY ("conceptId") REFERENCES "concepts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "donor_candidates" ADD CONSTRAINT "donor_candidates_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "languages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "donor_candidates" ADD CONSTRAINT "donor_candidates_donorId_fkey" FOREIGN KEY ("donorId") REFERENCES "languages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_targetLangId_fkey" FOREIGN KEY ("targetLangId") REFERENCES "languages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verses" ADD CONSTRAINT "verses_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "term_entries" ADD CONSTRAINT "term_entries_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "check_runs" ADD CONSTRAINT "check_runs_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "findings" ADD CONSTRAINT "findings_runId_fkey" FOREIGN KEY ("runId") REFERENCES "check_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "findings" ADD CONSTRAINT "findings_verseId_fkey" FOREIGN KEY ("verseId") REFERENCES "verses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
