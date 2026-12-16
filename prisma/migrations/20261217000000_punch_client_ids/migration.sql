-- AlterTable
ALTER TABLE "AttendanceSession" ADD COLUMN     "checkInClientId" TEXT,
ADD COLUMN     "checkOutClientId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceSession_checkInClientId_key" ON "AttendanceSession"("checkInClientId");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceSession_checkOutClientId_key" ON "AttendanceSession"("checkOutClientId");
