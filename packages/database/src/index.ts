import { PrismaClient } from '@prisma/client';

export * from '@prisma/client';

let singleton: PrismaClient | undefined;

/** Returns a process-wide PrismaClient singleton. */
export function getPrisma(): PrismaClient {
  if (!singleton) {
    singleton = new PrismaClient();
  }
  return singleton;
}

export { PrismaClient };
