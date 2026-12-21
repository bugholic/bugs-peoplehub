-- Company year cycle: first month (1-12) of the year that leave balances, proration, carry-forward
-- and holiday lists follow. 1 = January-December (previous behaviour, so existing orgs are unchanged).
ALTER TABLE "Organization" ADD COLUMN "yearStartMonth" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Organization" ADD CONSTRAINT "Organization_yearStartMonth_check" CHECK ("yearStartMonth" BETWEEN 1 AND 12);

-- Ledger entries written when a cycle change re-prorates join-year grants.
ALTER TYPE "AdjustmentKind" ADD VALUE 'CYCLE_CHANGE';
