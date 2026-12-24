-- Organization activity log (src/lib/activity.ts), read by organization admins on /activity.
CREATE TABLE "ActivityLog" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL DEFAULT '',
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'APP',
    "action" TEXT NOT NULL,
    "targetId" TEXT,
    "targetName" TEXT,
    "summary" TEXT NOT NULL,
    "changes" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ActivityLog_organizationId_createdAt_id_idx" ON "ActivityLog"("organizationId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "ActivityLog_organizationId_actorId_createdAt_idx" ON "ActivityLog"("organizationId", "actorId", "createdAt");

-- CreateIndex
CREATE INDEX "ActivityLog_organizationId_targetId_createdAt_idx" ON "ActivityLog"("organizationId", "targetId", "createdAt");

-- Supabase PostgREST exposure: RLS on, no policies (see 20261216010000_enable_rls).
ALTER TABLE "ActivityLog" ENABLE ROW LEVEL SECURITY;
