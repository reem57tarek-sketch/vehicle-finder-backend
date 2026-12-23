// ================ Middleware: فحص المدخلات (Validation) ================
// بيتأكد إن البيانات اللي جاية من المستخدم سليمة قبل ما توصل للـ Controller.
// لو فيه غلط بيرجّع 400 ومعاه قايمة بالحقول الغلط.

const AppError = require("../utils/AppError");

const hasControlCharacters = /[\u0000-\u001f\u007f]/;
// بيفحص قيمة واحدة حسب القاعدة (طول، إيميل، 6 أرقام، قوة الباسورد...) ويرجّع رسالة الغلط.
function problem(value, rule) {
  if (typeof value !== "string" || !value.trim()) return "must be a non-empty string";
  if (!rule.password && hasControlCharacters.test(value)) return "contains invalid characters";
  if (rule.max && value.length > rule.max) return `must be at most ${rule.max} characters`;
  if (rule.min && value.length < rule.min) return `must be at least ${rule.min} characters`;
  if (rule.password && Buffer.byteLength(value) > 72) return "must be at most 72 bytes";
  if (rule.strong && !(/\p{L}/u.test(value) && /\d/.test(value))) return "must contain at least one letter and one number";
  if (rule.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) return "must be a valid email address";
  if (rule.otp && !/^\d{6}$/.test(value)) return "must be exactly 6 digits";
  if (rule.refresh && !/^[A-Za-z0-9_-]{40,128}$/.test(value)) return "is not a valid refresh token";
  return null;
}
// بيستقبل قواعد الحقول ويرجّع Middleware. optional = مش لازم، nullable = ممكن null.
function validate(rules, source = "body") {
  return (req, res, next) => {
    const data = req[source];
    if (!data || typeof data !== "object" || Array.isArray(data)) return next(new AppError(400, `A valid ${source} is required`, "VALIDATION_ERROR"));
    const errors = [];
    for (const [field, rule] of Object.entries(rules)) {
      const value = data[field];
      if (value === undefined && rule.optional) continue;
      if (value === undefined || value === null) {
        if (value === null && rule.nullable) continue;
        errors.push({ field, message: "is required" });
        continue;
      }
      if (value === "" && rule.nullable) continue;
      const message = problem(value, rule);
      if (message) errors.push({ field, message });
    }
    if (errors.length) return next(Object.assign(new AppError(400, "Validation failed", "VALIDATION_ERROR"), { errors }));
    next();
  };
}
// قواعد جاهزة بنعيد استخدامها في الـ Routes.
module.exports = {
  validate,
  email: { email: true, max: 254 },
  otp: { otp: true },
  refreshToken: { refresh: true },
  // New passwords must be 8-72 bytes with at least one letter and one number.
  newPassword: { min: 8, password: true, strong: true },
  // Existing passwords are only checked for presence/size so older accounts can still log in.
  currentPassword: { password: true },
};
