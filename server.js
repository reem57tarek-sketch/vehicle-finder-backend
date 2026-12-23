// ================ نقطة البداية (Entry Point) ================
// ده أول ملف بيشتغل لما السيرفر يقوم (node server.js).
// الترتيب: يقرأ الإعدادات (config) ← يجهّز الداتابيز ← يجهّز الإيميل ← يبني الـ app ← يفتح البورت.
// كمان فيه إيقاف آمن (shutdown) عشان السيرفر يقفل الاتصالات بهدوء.

// تحميل ملف .env (لو موجود) في المتغيرات البيئية. على MonsterASP القيم بتيجي من web.config.
require("dotenv").config({ quiet: true });
const logger = require("./utils/logger");
const { loadConfig } = require("./config/env");
const { createDatabase } = require("./config/db");
const { createEmailService } = require("./services/emailService");
const { createApp } = require("./app");

function start() {
  // 1) قراءة والتحقق من كل الإعدادات. لو ناقص حاجة مهمة (زي JWT_SECRET) السيرفر بيقف برسالة واضحة.
  const config = loadConfig();
  // 2) تجهيز اتصال MongoDB (مش بيتصل فعليًا إلا أول استخدام).
  const database = createDatabase(config);
  // 3) تجهيز خدمة الإيميل (SMTP / Brevo / Resend حسب الإعدادات).
  const emailService = createEmailService(config);
  // 4) بناء تطبيق Express وتمرير الـ config والداتابيز والإيميل ليه (Dependency Injection).
  const app = createApp({ config, database, emailService });
  // 5) فتح البورت وبدء استقبال الطلبات.
  const server = app.listen(config.port, config.host);
  server.once("listening", () => {
    logger.info("server.started", { port: config.port, host: config.host, environment: process.env.NODE_ENV || "development" });
  });
  // تسخين الاتصال بالداتابيز في الخلفية عشان أول طلب ما يتأخرش.
  database.check().catch((error) => logger.warn("database.warmup_failed", { error }));
  // حدود زمنية لحماية السيرفر من الطلبات البطيئة.
  server.requestTimeout = 30000;
  server.headersTimeout = 15000;
  let stopping = false;
  // إيقاف آمن: يقفل السيرفر والإيميل والداتابيز، ولو علّق أكتر من 10 ثواني يخرج بالقوة.
  function shutdown(reason, exitCode = 0) {
    if (stopping) return;
    stopping = true;
    logger.info("server.stopping", { reason });
    const deadline = setTimeout(() => process.exit(1), 10000);
    deadline.unref();
    server.close(async () => {
      try {
        emailService.close();
        await database.close();
      } catch (error) {
        logger.error("server.shutdown_failed", { error });
        exitCode = 1;
      }
      clearTimeout(deadline);
      process.exitCode = exitCode;
    });
  }
  server.on("error", (error) => {
    logger.error("server.listen_failed", { error });
    shutdown("listen_error", 1);
  });
  // أحداث النظام: لما الاستضافة توقف التطبيق، أو لو حصل خطأ غير متوقع، نقفل بشكل نضيف.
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
  try { start(); } catch (error) {
    logger.error("server.startup_failed", { error });
    process.exitCode = 1;
  }
}
module.exports = { start };
