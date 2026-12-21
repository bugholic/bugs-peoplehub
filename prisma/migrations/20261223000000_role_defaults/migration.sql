-- Per-organization permissions for the built-in MANAGER / EMPLOYEE roles (edited on /roles).
-- NULL = factory defaults, so existing organizations are unchanged.
ALTER TABLE "Organization" ADD COLUMN "roleDefaults" JSONB;
