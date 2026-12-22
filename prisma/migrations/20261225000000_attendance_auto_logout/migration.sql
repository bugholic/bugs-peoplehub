-- Auto-logout tag: a session force-closed 6h after its shift end (from the check-in location).
ALTER TABLE "AttendanceLog" ADD COLUMN     "autoLogout" BOOLEAN NOT NULL DEFAULT false;
