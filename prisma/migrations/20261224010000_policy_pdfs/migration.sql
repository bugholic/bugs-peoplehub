-- Policies are uploaded PDFs: store the original file name and size, drop the typed body.
ALTER TABLE "Policy" ADD COLUMN "fileName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Policy" ADD COLUMN "fileSize" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Policy" DROP COLUMN "body";
