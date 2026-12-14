-- Org-wide switch for the home-screen Google Calendar card (on by default, as before).
ALTER TABLE "Organization" ADD COLUMN "calendarEnabled" BOOLEAN NOT NULL DEFAULT true;
