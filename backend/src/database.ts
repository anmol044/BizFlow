import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

export function database(connectionString: string | undefined) {
  if (!connectionString) throw new Error("DATABASE_URL required");
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString, connectionTimeoutMillis: 10000 }),
  });
}
