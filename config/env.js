// ================ الإعدادات (Config) ================
// بيقرأ المتغيرات البيئية (من web.config على MonsterASP) ويتأكد إنها صح قبل ما السيرفر يشتغل.
// لو أي قيمة غلط السيرفر مش بيقوم، وده أحسن من إنه يشتغل بإعدادات ناقصة.

// دالة مساعدة: بتتأكد إن القيمة رقم صحيح في المدى المسموح.
function integer(env, key, fallback, max = 2147483647, min = 1) {
  const raw = env[key] ?? fallback;
  if (!/^\d+$/.test(String(raw)) || Number(raw) < min || Number(raw) > max) throw new Error(`${key} must be an integer between ${min} and ${max}`);
  return Number(raw);
}
// دالة مساعدة: بتتأكد إن الرابط صحيح (و HTTPS في الإنتاج).
function httpUrl(value, key, production) {
  let url;
  try { url = new URL(value); } catch { throw new Error(`${key} must be a valid absolute URL`); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash ||
      (production && url.protocol !== "https:")) throw new Error(`${key} must be an HTTP URL (HTTPS in production), without credentials, query or fragment`);
  return url.toString().replace(/\/$/, "");
}
// إعدادات MongoDB: رابط الاتصال MONGODB_URI واسم الداتابيز.
function loadDatabaseConfig(env = process.env) {
  const mongoUri = env.MONGODB_URI;
  if (!mongoUri || !/^mongodb(?:\+srv)?:\/\//.test(mongoUri)) throw new Error("MONGODB_URI must be a MongoDB connection string");
  const mongoDbName = env.MONGODB_DB_NAME || "vehicle_finder";
  if (!/^[a-zA-Z0-9_-]+$/.test(mongoDbName)) throw new Error("MONGODB_DB_NAME must contain letters, digits, underscores or hyphens");
  return { mongoUri, mongoDbName, dbPoolMax: integer(env, "DB_POOL_MAX", 10, 100), dbTimeout: integer(env, "DB_TIMEOUT_MS", 5000, 60000) };
}
// الدالة الرئيسية: بتجمع كل الإعدادات في object واحد.
function loadConfig(env = process.env) {
  const production = env.NODE_ENV === "production";
  const port = integer(env, "PORT", 3000, 65535);
  // JWT_SECRET لازم يكون 32 حرف على الأقل (بيتوقّع بيه التوكن).
  if (!env.JWT_SECRET || Buffer.byteLength(env.JWT_SECRET) < 32) throw new Error("JWT_SECRET must contain at least 32 bytes");
  const database = loadDatabaseConfig(env);
  const publicUrl = env.PUBLIC_BASE_URL || env.RENDER_EXTERNAL_URL || (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : undefined);
  if (production && !publicUrl) throw new Error("PUBLIC_BASE_URL is required in production");
  const baseUrl = httpUrl(publicUrl || `http://localhost:${port}`, "PUBLIC_BASE_URL", production);
  // اختيار مزوّد الإيميل: smtp / brevo / resend / disabled (EMAIL_PROVIDER).
  const emailProvider = env.EMAIL_PROVIDER ||
    (env.BREVO_API_KEY ? "brevo" : env.RESEND_API_KEY ? "resend" : env.SMTP_HOST ? "smtp" : "disabled");
  if (!["brevo", "resend", "smtp", "disabled"].includes(emailProvider)) throw new Error("EMAIL_PROVIDER must be brevo, resend, smtp or disabled");
  if (production && emailProvider === "disabled") throw new Error("Configure a production email provider (brevo, resend or smtp)");
  if (emailProvider !== "disabled" && !env.EMAIL_FROM) throw new Error("EMAIL_FROM is required for email delivery");
  if (emailProvider === "brevo" && !env.BREVO_API_KEY) throw new Error("BREVO_API_KEY is required");
  if (emailProvider === "resend" && !env.RESEND_API_KEY) throw new Error("RESEND_API_KEY is required");
  if (emailProvider === "smtp" && !(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASSWORD)) throw new Error("SMTP_HOST, SMTP_USER and SMTP_PASSWORD are required");
  if (env.SMTP_SECURE !== undefined && !["true", "false"].includes(env.SMTP_SECURE)) throw new Error("SMTP_SECURE must be true or false");
  return {
    production, environment: env.NODE_ENV || "development",
    platform: env.RAILWAY_PROJECT_ID || env.RAILWAY_PUBLIC_DOMAIN ? "railway" :
      env.RENDER || env.RENDER_EXTERNAL_URL ? "render" : "standalone",
    port, host: "0.0.0.0", baseUrl,
    jwtSecret: env.JWT_SECRET, emailProvider,
    smtpPort: integer(env, "SMTP_PORT", 587, 65535),
    // مدد الصلاحية: Access token ساعة، Refresh token 30 يوم، كود OTP 10 دقايق، انتظار 60 ثانية بين كودين.
    accessTokenTtl: integer(env, "ACCESS_TOKEN_TTL_SECONDS", 3600, 86400, 60),
    refreshTokenTtlDays: integer(env, "REFRESH_TOKEN_TTL_DAYS", 30, 365),
    otpTtlMinutes: integer(env, "OTP_TTL_MINUTES", 10, 60),
    otpResendCooldownSeconds: integer(env, "OTP_RESEND_COOLDOWN_SECONDS", 60, 3600, 0),
    bcryptCost: integer(env, "BCRYPT_COST", 10, 15, 8),
    // حدود الـ Rate Limit: 10 محاولات لكل حساب، 300 لكل IP كل 15 دقيقة.
    rateLimitPerAccount: integer(env, "RATE_LIMIT_PER_ACCOUNT", 10, 10000),
    rateLimitPerIp: integer(env, "RATE_LIMIT_PER_IP", 300, 100000),
    docsEnabled: env.DOCS_ENABLED !== "false",
    trustProxy: integer(env, "TRUST_PROXY", 1, 10, 0),
    ...database,
    // المواقع المسموح لها تكلم الـ API (الفرونت)، من CORS_ORIGINS مفصولة بفواصل.
    corsOrigins: (env.CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean).map((s) => {
      const url = httpUrl(s, "CORS_ORIGINS", production);
      if (new URL(url).origin !== url) throw new Error("CORS_ORIGINS entries must be origins without paths");
      return url;
    }),
  };
}
module.exports = { loadConfig, loadDatabaseConfig };
