// ================ تجميع التطبيق (App) ================
// هنا بنركّب كل حاجة بالترتيب، والترتيب مهم لأن الطلب بيعدّي عليهم واحد ورا التاني:
//   الطلب ← Logger ← الحماية (helmet/CORS) ← قراءة JSON ← Rate Limit ← Route ← Controller ← Model ← الرد
// وأي خطأ بيروح لـ errorHandler في آخر الملف.

const express = require("express");
const AppError = require("./utils/AppError");
const errorHandler = require("./middleware/errorHandler");
const requestLogger = require("./middleware/requestLogger");
const { createUserModel } = require("./models/User");
const { createAuthController } = require("./controllers/authController");
const { createUserController } = require("./controllers/userController");
const { version } = require("./package.json");
const swaggerUi = require("swagger-ui-express");
const helmet = require("helmet");
const compression = require("compression");
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const { createOpenApi } = require("./docs/openapi");
const theme = require("./docs/swaggerTheme");

// بنبني الـ app من أجزاء جاهزة (config, database, emailService, userModel) عشان نقدر نختبرها بسهولة.
function createApp({ config, database, emailService, userModel = createUserModel(database) }) {
  const app = express();
  // إخفاء إن السيرفر Express (أمان بسيط).
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy ?? 1);
  app.set("json spaces", 2);
  app.set("etag", false);
  // أول Middleware: بيدّي كل طلب رقم مميز (requestId) ويسجّل وقته ونتيجته.
  app.use(requestLogger);
  // helmet: بيضيف headers أمان جاهزة.
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: "cross-origin" } }));
  // ضغط الردود لتقليل حجم البيانات.
  app.use(compression());
  // CORS: بنسمح بس للمواقع المكتوبة في CORS_ORIGINS (الفرونت) إنها تكلم الـ API من المتصفح.
  app.use((req, res, next) => {


    res.setHeader("X-Content-Type-Options", "nosniff");
    // API responses carry personal data and must never be cached; documentation assets may be.
    if (!/^\/(api-docs|openapi\.json)/.test(req.path)) res.setHeader("Cache-Control", "no-store");
    const origin = req.headers.origin;
    if (origin) {
      res.vary("Origin");
      if (config.corsOrigins.includes(origin)) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
        res.setHeader("Access-Control-Expose-Headers", "X-Request-Id");
      } else if (req.method === "OPTIONS") {
        return next(new AppError(403, "Origin is not allowed", "CORS_ORIGIN_DENIED"));
      }
    }
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });
  // قراءة جسم الطلب JSON (الحد الأقصى 32kb).
  app.use(express.json({ limit: "32kb" }));
  // توثيق Swagger: بيتبني من docs/openapi.js وبيظهر على /api-docs/.
  const openapi = createOpenApi(config);
  if (config.docsEnabled !== false) app.get("/openapi.json", (req, res) => res.json(openapi));
  const docsOptions = {
    customSiteTitle: "Vehicle Finder API Documentation",
    customCss: theme.css,
    customJsStr: theme.js,
    swaggerOptions: {
      url: "/openapi.json",
      validatorUrl: null,
      persistAuthorization: true,
      displayRequestDuration: true,
      docExpansion: "list",
      filter: true,
      tryItOutEnabled: true,
      defaultModelsExpandDepth: 0,
    },
  };
  if (config.docsEnabled !== false) app.use("/api-docs", (req, res, next) => { req.logRoute = "/api-docs"; res.setHeader("Cache-Control", "public, max-age=3600"); next(); },
    swaggerUi.serveFiles(null, docsOptions), swaggerUi.setup(null, docsOptions));
  // صفحة بسيطة بتقول إن الـ API شغال.
  app.get("/", (req, res) => res.json({
    status: "running",
    service: "Vehicle Finder API",
    version,
    health: "/health",
    ...(config.docsEnabled !== false ? { docs: "/api-docs/", openapi: "/openapi.json" } : {}),
  }));
  // فحص سريع: السيرفر حي؟ (من غير داتابيز).
  app.get("/health/live", (req, res) => res.json({ status: "ok" }));
  // فحص جاهزية: بيعمل ping على MongoDB. ده اللي تحطه في UptimeRobot (/health).
  const readiness = async (req, res) => {
    try {
      await database.check();
    } catch (cause) {
      throw new AppError(503, "MongoDB is unavailable or its indexes are not ready", "DATABASE_NOT_READY", { cause });
    }
    res.json({ status: "ok", database: "connected" });
  };
  app.get("/health", readiness);
  // الـ authMiddleware: حارس بيتأكد من التوكن قبل أي endpoint محمي (ملف middleware/authMiddleware.js).
  const authMiddleware = require("./middleware/authMiddleware")(config.jwtSecret, userModel);
  app.get("/api/auth/profile", authMiddleware, (req, res) => res.json({ message: "Access granted", user: req.user }));
  // Rate Limiting: تحديد عدد الطلبات لمنع التخمين والسبام (15 دقيقة لكل IP، وحد أصغر لكل إيميل).
  const limitOptions = { windowMs: 15 * 60 * 1000, standardHeaders: "draft-7", legacyHeaders: false, validate: { xForwardedForHeader: false },
    handler: (req, res, next) => next(new AppError(429, "Too many requests. Please try again later.", "RATE_LIMITED")) };
  const perIp = rateLimit({ ...limitOptions, limit: config.rateLimitPerIp || 300 });
  const perAccount = rateLimit({ ...limitOptions, limit: config.rateLimitPerAccount || 10,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${String(req.body?.email || "").trim().toLowerCase().slice(0, 254)}` });
  // الـ endpoints الحساسة (login/register/OTP...) عليها حد على الـ IP وعلى الحساب كمان.
  for (const route of ["login", "register", "verify-otp", "resend-verification", "forgot-password", "reset-password"]) {
    app.post(`/api/auth/${route}`, perIp, perAccount, (req, res, next) => next("route"));
  }
  for (const route of ["refresh", "logout"]) app.post(`/api/auth/${route}`, perIp, (req, res, next) => next("route"));
  // ربط الـ Routes: /api/auth ← authRoutes ← authController. بنمرّر الـ Model والإيميل للـ Controller.
  app.use("/api/auth", require("./routes/authRoutes")(createAuthController(userModel, emailService, config), authMiddleware));
  // /api/users ← userRoutes ← userController (كلها محمية بالتوكن).
  app.use("/api/users", require("./routes/userRoutes")(createUserController(userModel, config), authMiddleware));
  // أي مسار مش موجود يرجع 404.
  app.use((req, res, next) => next(new AppError(404, "Route not found", "NOT_FOUND")));
  // آخر محطة: أي خطأ حصل في أي مكان بيتحوّل هنا لرد JSON منظم (ملف middleware/errorHandler.js).
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
