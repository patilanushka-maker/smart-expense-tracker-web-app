const env = require('./config/env');
const { disconnectDatabase } = require('./config/db');
const createApp = require('./app');

// Fail fast on startup if required database or JWT configuration is missing/invalid
env.getDatabaseUrl();
env.getJwtSecret();

const app = createApp();

const server = app.listen(env.port, () => {
  console.log(
    `Smart Expense Tracker API listening on http://localhost:${env.port} (${env.nodeEnv})`
  );
});

async function shutdown(signal) {
  console.log(`Received ${signal}. Closing HTTP server and database pool...`);
  server.close(async () => {
    await disconnectDatabase();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
