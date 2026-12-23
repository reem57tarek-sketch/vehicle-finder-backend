// ================ Middleware: تسجيل الطلبات (Logger) ================
// بيدّي كل طلب رقم مميز (X-Request-Id) ويسجّل المسار والنتيجة وزمن التنفيذ.

const { randomUUID } = require("crypto");
const logger = require("../utils/logger");
module.exports = (req, res, next) => {
  // رقم الطلب: بيظهر في الرد وفي الـ logs، تقدر تربط بينهم وقت الأخطاء.
  req.id = randomUUID();
  res.setHeader("X-Request-Id", req.id);
  const start = process.hrtime.bigint();
  const log = (aborted) => logger.info("request.completed", {
    requestId: req.id, method: req.method,
    route: req.logRoute || (req.route ? `${req.logBaseUrl || req.baseUrl || ""}${req.route.path}` : `${req.logBaseUrl || ""}/unmatched`),
    status: aborted ? 499 : res.statusCode, aborted,
    durationMs: Math.round(Number(process.hrtime.bigint() - start) / 1e6),
  });
  // لما الرد يخلص بنسجّل النتيجة والمدة.
  res.once("finish", () => log(false));
  res.once("close", () => { if (!res.writableFinished) log(true); });
  next();
};
