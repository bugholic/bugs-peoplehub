-- Composite indexes for the tenant-scoped employee lookups every screen makes:
-- active directory/lookups (organizationId, status), department presence
-- (organizationId, departmentId, status) and direct reports / manager counts
-- (organizationId, reportingManagerId, status). See DEVLOG D-55.
CREATE INDEX "Employee_organizationId_status_idx" ON "Employee"("organizationId", "status");
CREATE INDEX "Employee_organizationId_departmentId_status_idx" ON "Employee"("organizationId", "departmentId", "status");
CREATE INDEX "Employee_organizationId_reportingManagerId_status_idx" ON "Employee"("organizationId", "reportingManagerId", "status");
