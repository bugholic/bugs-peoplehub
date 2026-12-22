-- Per-organization email switches: notification types whose email is suppressed (empty = all on).
ALTER TABLE "Organization" ADD COLUMN     "emailDisabledTypes" TEXT[] DEFAULT ARRAY[]::TEXT[];
