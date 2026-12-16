-- AlterTable
ALTER TABLE "AttendanceSession" ADD COLUMN     "locationFlags" TEXT[] DEFAULT ARRAY[]::TEXT[];
