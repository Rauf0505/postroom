import { getPrisma, PrismaClient } from '@postroom/database';

const globalForPrisma = globalThis as unknown as { postroomPrisma?: PrismaClient };

/** Process-wide Prisma client (survives Next.js dev hot reload). */
export const prisma: PrismaClient = globalForPrisma.postroomPrisma ?? getPrisma();
if (process.env.NODE_ENV !== 'production') globalForPrisma.postroomPrisma = prisma;
