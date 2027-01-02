-- One phone can receive for several organizations of the same login (src/lib/push.ts): unique per employee, not per token.
CREATE UNIQUE INDEX "PushDevice_token_employeeId_key" ON "PushDevice"("token", "employeeId");
DROP INDEX "PushDevice_token_key";
