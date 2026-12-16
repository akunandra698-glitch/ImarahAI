import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: ['error', 'warn'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

// Configure SQLite pragmas for better concurrency when backend + AI worker run simultaneously
prisma
  .$queryRawUnsafe('PRAGMA journal_mode = WAL;')
  .then(() => prisma.$queryRawUnsafe('PRAGMA busy_timeout = 10000;'))
  .then(() => prisma.$queryRawUnsafe('PRAGMA synchronous = NORMAL;'))
  .catch((err) => {
    console.warn('[Prisma] Could not apply SQLite concurrency pragmas:', err?.message || err);
  });

export default prisma;
