-- AlterTable
ALTER TABLE "projects" ADD COLUMN     "donorLangId" TEXT,
ADD COLUMN     "draftTranslationId" TEXT,
ADD COLUMN     "sourceTranslationId" TEXT;

-- CreateIndex
CREATE INDEX "projects_donorLangId_idx" ON "projects"("donorLangId");

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_donorLangId_fkey" FOREIGN KEY ("donorLangId") REFERENCES "languages"("id") ON DELETE SET NULL ON UPDATE CASCADE;
