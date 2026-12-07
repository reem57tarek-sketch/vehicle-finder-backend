
require("dotenv").config({ quiet: true });

const logger = require("./utils/logger");
const { loadConfig } = require("./config/env");
const { createDatabase } = require("./config/db");
const { createEmailService } = require("./services/emailService");
const { createApp } = require("./app");

function start() {
  const config = loadConfig();
  const database = createDatabase(config);
  const emailService = createEmailService(config);

  let stopping = false;
  let databasePromise = Promise.resolve();

  const app = createApp({
    config,
    database,
    emailService,
  });

  const server = app.listen(config.port, config.host);

  server.requestTimeout = 30000;
  server.headersTimeout = 15000;

  async function shutdown(reason, exitCode = 0) {
    if (stopping) return;

    stopping = true;

    logger.info("server.stopping", { reason });

    const deadline = setTimeout(() => {
      logger.error("server.shutdown_timeout");
      process.exit(1);
    }, 10000);

    deadline.unref();

    try {
      if (server.listening) {
        await new Promise((resolve, reject) => {
          server.close((error) => {
            if (error) reject(error);
            else resolve();
          });
        });
      }

      await databasePromise;

      emailService.close();

      await database.close();

      clearTimeout(deadline);
      process.exitCode = exitCode;
    } catch (error) {
      logger.error("server.shutdown_failed", { error });

      clearTimeout(deadline);
      process.exitCode = 1;
    }
  }

  server.once("listening", () => {
    logger.info("server.started", {
      port: config.port,
      host: config.host,
      environment: config.environment,
    });

    databasePromise = database.check().catch((error) => {
      logger.error("database.connection_failed", { error });
    });
  });

  server.once("error", (error) => {
    logger.error("server.listen_failed", { error });

    emailService.close();

    database.close().catch((dbError) => {
      logger.error("database.disconnect_failed", {
        error: dbError,
      });
    });

    process.exitCode = 1;
  });

  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));

  process.once("uncaughtException", (error) => {
    logger.error("process.uncaught_exception", { error });
    shutdown("uncaughtException", 1);
  });

  process.once("unhandledRejection", (error) => {
    logger.error("process.unhandled_rejection", { error });
    shutdown("unhandledRejection", 1);
  });

  return server;
}

if (require.main === module) {
  try {
    start();
  } catch (error) {
    logger.error("server.startup_failed", { error });
    process.exitCode = 1;
  }
}

module.exports = { start };
