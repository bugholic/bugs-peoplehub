-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('ACTIVE', 'DEACTIVATED');

-- CreateEnum
CREATE TYPE "SubscriptionEventType" AS ENUM ('ACTIVATED', 'RENEWED', 'EXTENDED', 'PLAN_CHANGED', 'DEACTIVATED', 'REACTIVATED', 'NOTE');

-- CreateTable
CREATE TABLE "Plan" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "durationDays" INTEGER NOT NULL DEFAULT 30,
    "modules" TEXT[],
    "maxEmployees" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subscription" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "activatedAt" TIMESTAMP(3),
    "deactivatedAt" TIMESTAMP(3),
    "paymentReference" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionEvent" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "type" "SubscriptionEventType" NOT NULL,
    "fromPlanId" TEXT,
    "toPlanId" TEXT,
    "fromExpiresAt" TIMESTAMP(3),
    "toExpiresAt" TIMESTAMP(3),
    "amount" DECIMAL(10,2),
    "currency" TEXT,
    "paymentReference" TEXT,
    "notes" TEXT,
    "actorId" TEXT NOT NULL,
    "actorEmail" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Plan_slug_key" ON "Plan"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Subscription_organizationId_key" ON "Subscription"("organizationId");

-- CreateIndex
CREATE INDEX "Subscription_status_idx" ON "Subscription"("status");

-- CreateIndex
CREATE INDEX "Subscription_expiresAt_idx" ON "Subscription"("expiresAt");

-- CreateIndex
CREATE INDEX "SubscriptionEvent_subscriptionId_createdAt_idx" ON "SubscriptionEvent"("subscriptionId", "createdAt");

-- CreateIndex
CREATE INDEX "SubscriptionEvent_organizationId_idx" ON "SubscriptionEvent"("organizationId");

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionEvent" ADD CONSTRAINT "SubscriptionEvent_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seed the default plans. Module keys match src/lib/plans.ts#PLAN_MODULES.
INSERT INTO "Plan" ("id", "slug", "name", "description", "price", "currency", "durationDays", "modules", "maxEmployees", "active", "sortOrder", "createdAt", "updatedAt") VALUES
  ('plan_trial', 'trial', 'Trial', 'Free evaluation plan', 0, 'INR', 14, ARRAY['employees','leave','attendance','org_chart','settings','members'], 10, true, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('plan_starter', 'starter', 'Starter', 'Core HR for small teams', 2999, 'INR', 30, ARRAY['employees','leave','attendance','org_chart'], 25, true, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('plan_growth', 'growth', 'Growth', 'Full HR operations with roles and member management', 7999, 'INR', 30, ARRAY['employees','leave','attendance','org_chart','settings','members','roles'], 100, true, 2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('plan_enterprise', 'enterprise', 'Enterprise', 'Unlimited employees and every module', 19999, 'INR', 30, ARRAY['employees','leave','attendance','org_chart','settings','members','roles'], NULL, true, 3, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;

-- Every existing organization gets a 30-day trial so nobody is locked out by the rollout.
INSERT INTO "Subscription" ("id", "organizationId", "planId", "status", "startsAt", "expiresAt", "activatedAt", "createdAt", "updatedAt")
SELECT 'sub_' || o."id", o."id", 'plan_trial', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '30 days', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Organization" o
WHERE NOT EXISTS (SELECT 1 FROM "Subscription" s WHERE s."organizationId" = o."id");
