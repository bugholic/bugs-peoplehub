-- Event tags and announcements (src/lib/events.ts, /api/events).
-- Idempotent: Prisma 7.4+ commits each statement separately, so a failed run can leave
-- earlier statements applied. Re-running after `migrate resolve --rolled-back` must finish
-- without duplicating tables, indexes, constraints or seeded tags.
CREATE TABLE IF NOT EXISTS "EventTag" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL,
    "systemKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EventTag_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Announcement" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT '',
    "title" TEXT NOT NULL,
    "body" TEXT,
    "tagId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Announcement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "EventTag_organizationId_name_key" ON "EventTag"("organizationId", "name");
CREATE UNIQUE INDEX IF NOT EXISTS "EventTag_organizationId_systemKey_key" ON "EventTag"("organizationId", "systemKey");
CREATE INDEX IF NOT EXISTS "EventTag_organizationId_idx" ON "EventTag"("organizationId");
CREATE INDEX IF NOT EXISTS "Announcement_organizationId_createdAt_idx" ON "Announcement"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "Announcement_organizationId_tagId_idx" ON "Announcement"("organizationId", "tagId");

ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "eventTagsSeeded" BOOLEAN NOT NULL DEFAULT false;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'Announcement_tagId_fkey' AND conrelid = to_regclass('"Announcement"')
    ) THEN
        ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "EventTag"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'Announcement_authorId_fkey' AND conrelid = to_regclass('"Announcement"')
    ) THEN
        ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
END $$;

-- Default tags for organizations that already exist.
INSERT INTO "EventTag" ("id", "organizationId", "name", "systemKey", "updatedAt")
SELECT gen_random_uuid()::text, o."id", v."name", v."key", CURRENT_TIMESTAMP
FROM "Organization" o
CROSS JOIN (VALUES ('Birthday', 'BIRTHDAY'), ('Anniversary', 'ANNIVERSARY'), ('General', 'GENERAL')) AS v("name", "key")
ON CONFLICT DO NOTHING;

UPDATE "Organization" SET "eventTagsSeeded" = true WHERE "eventTagsSeeded" IS DISTINCT FROM true;

-- Supabase PostgREST exposure: RLS on, no policies (see 20261216010000_enable_rls).
ALTER TABLE "EventTag" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Announcement" ENABLE ROW LEVEL SECURITY;
