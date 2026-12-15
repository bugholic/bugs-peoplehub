-- Company email domain: people signing in with a verified address on it join the organization automatically.
ALTER TABLE "Organization" ADD COLUMN "emailDomain" TEXT;
CREATE UNIQUE INDEX "Organization_emailDomain_key" ON "Organization"("emailDomain");
