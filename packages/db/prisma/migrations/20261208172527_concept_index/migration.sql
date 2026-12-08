-- CreateTable
CREATE TABLE "concept_indexes" (
    "translationId" TEXT NOT NULL,
    "builtAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verseCount" INTEGER NOT NULL,
    "tokenCount" INTEGER NOT NULL,

    CONSTRAINT "concept_indexes_pkey" PRIMARY KEY ("translationId")
);

-- CreateTable
CREATE TABLE "concept_occurrences" (
    "id" TEXT NOT NULL,
    "translationId" TEXT NOT NULL,
    "conceptKey" TEXT NOT NULL,
    "verseRef" TEXT NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "concept_occurrences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "source_verse_tokens" (
    "translationId" TEXT NOT NULL,
    "verseRef" TEXT NOT NULL,
    "tokenCount" INTEGER NOT NULL,

    CONSTRAINT "source_verse_tokens_pkey" PRIMARY KEY ("translationId","verseRef")
);

-- CreateIndex
CREATE UNIQUE INDEX "concept_occurrences_translationId_conceptKey_verseRef_key" ON "concept_occurrences"("translationId", "conceptKey", "verseRef");

-- AddForeignKey
ALTER TABLE "concept_occurrences" ADD CONSTRAINT "concept_occurrences_translationId_fkey" FOREIGN KEY ("translationId") REFERENCES "concept_indexes"("translationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_verse_tokens" ADD CONSTRAINT "source_verse_tokens_translationId_fkey" FOREIGN KEY ("translationId") REFERENCES "concept_indexes"("translationId") ON DELETE CASCADE ON UPDATE CASCADE;
