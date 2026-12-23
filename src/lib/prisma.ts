import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

function createClient() {
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
  return new PrismaClient({ adapter });
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * Raw Prisma client with NO tenant filtering. Only for code that legitimately spans
 * organizations (auth tables, seed scripts, one-off maintenance). Request code uses `db`.
 */
export const dbUnscoped = globalForPrisma.prisma ?? createClient();
if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = dbUnscoped;
