const { PrismaClient } = require('@prisma/client');
const env = require('./env');

// Reuse a single PrismaClient instance in development to avoid exhausting
// PostgreSQL connection limits during hot reloads.
const globalForPrisma = globalThis;

/**
 * Returns the singleton PrismaClient instance after verifying that
 * DATABASE_URL is configured for PostgreSQL.
 * Does not auto-connect until a query or checkDatabaseConnection() is invoked.
 * @returns {PrismaClient}
 */
function getPrismaClient() {
  env.getDatabaseUrl();

  if (!globalForPrisma.__smartExpensePrisma) {
    globalForPrisma.__smartExpensePrisma = new PrismaClient({
      log: env.nodeEnv === 'development' ? ['warn', 'error'] : ['error'],
    });
  }

  return globalForPrisma.__smartExpensePrisma;
}

/**
 * Explicitly verifies live connectivity to PostgreSQL using a lightweight
 * read-only probe query (`SELECT 1`). Never fakes a successful connection.
 * @returns {Promise<{ connected: boolean, database: string }>}
 */
async function checkDatabaseConnection() {
  const prisma = getPrismaClient();
  await prisma.$queryRaw`SELECT 1`;
  return {
    connected: true,
    database: env.maskDatabaseUrl(process.env.DATABASE_URL),
  };
}

/**
 * Gracefully closes the Prisma database connection pool if initialized.
 * @returns {Promise<void>}
 */
async function disconnectDatabase() {
  if (globalForPrisma.__smartExpensePrisma) {
    await globalForPrisma.__smartExpensePrisma.$disconnect();
    delete globalForPrisma.__smartExpensePrisma;
  }
}

module.exports = {
  getPrismaClient,
  checkDatabaseConnection,
  disconnectDatabase,
};
