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

function createApp({ config, database, emailService, userModel = createUserModel(database) }) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy ?? 1);
  app.set("json spaces", 2);
  app.set("etag", false);
  app.use(requestLogger);
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(compression());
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
  app.use(express.json({ limit: "32kb" }));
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
  app.get("/", (req, res) => res.json({
    status: "running",
    service: "Vehicle Finder API",
    version,
    health: "/health",
    ...(config.docsEnabled !== false ? { docs: "/api-docs/", openapi: "/openapi.json" } : {}),
  }));
  app.get("/health/live", (req, res) => res.json({ status: "ok" }));
  const readiness = async (req, res) => {
    try {
      await database.check();
    } catch (cause) {
      throw new AppError(503, "MongoDB is unavailable or its indexes are not ready", "DATABASE_NOT_READY", { cause });
    }
    res.json({ status: "ok", database: "connected" });
  };
  app.get("/health", readiness);
  const authMiddleware = require("./middleware/authMiddleware")(config.jwtSecret, userModel);
  app.get("/api/auth/profile", authMiddleware, (req, res) => res.json({ message: "Access granted", user: req.user }));
  const limitOptions = { windowMs: 15 * 60 * 1000, standardHeaders: "draft-7", legacyHeaders: false, validate: { xForwardedForHeader: false },
    handler: (req, res, next) => next(new AppError(429, "Too many requests. Please try again later.", "RATE_LIMITED")) };
  const perIp = rateLimit({ ...limitOptions, limit: config.rateLimitPerIp || 300 });
  const perAccount = rateLimit({ ...limitOptions, limit: config.rateLimitPerAccount || 10,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${String(req.body?.email || "").trim().toLowerCase().slice(0, 254)}` });
  for (const route of ["login", "register", "verify-otp", "resend-verification", "forgot-password", "reset-password"]) {
    app.post(`/api/auth/${route}`, perIp, perAccount, (req, res, next) => next("route"));
  }
  for (const route of ["refresh", "logout"]) app.post(`/api/auth/${route}`, perIp, (req, res, next) => next("route"));
  app.use("/api/auth", require("./routes/authRoutes")(createAuthController(userModel, emailService, config), authMiddleware));
  app.use("/api/users", require("./routes/userRoutes")(createUserController(userModel, config), authMiddleware));
  app.use((req, res, next) => next(new AppError(404, "Route not found", "NOT_FOUND")));
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
