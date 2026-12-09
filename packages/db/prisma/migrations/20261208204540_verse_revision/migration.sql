-- AlterEnum
ALTER TYPE "CheckType" ADD VALUE 'REVISION_SWAP';

-- AlterTable
ALTER TABLE "verses" ADD COLUMN     "revision" TEXT;
