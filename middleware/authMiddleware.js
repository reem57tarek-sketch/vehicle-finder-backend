// ================ Middleware: الحارس (Authentication) ================
// بيحمي الـ endpoints. بيقرأ التوكن من header: Authorization: Bearer <token>
// لو التوكن سليم بيحط بيانات المستخدم في req.user وبعدها الـ Controller يشتغل.

const jwt = require("jsonwebtoken");
const AppError = require("../utils/AppError");
module.exports = (secret, User) => async (req, res, next) => {
  // استخراج التوكن من الـ header. لو مش موجود ← 401.
  const match = req.headers.authorization?.match(/^Bearer\s+(\S+)$/i);
  if (!match) return next(new AppError(401, "Access denied. Token is required", "AUTH_REQUIRED"));
  let decoded;
  try {
    // التأكد إن التوكن مش مزوّر ومش منتهي (باستخدام JWT_SECRET).
    decoded = jwt.verify(match[1], secret, { algorithms: ["HS256"] });
    if (!decoded || typeof decoded !== "object" || !decoded.user_id ||
        !["string", "number"].includes(typeof decoded.user_id)) throw new Error("Invalid claims");
  } catch {
    return next(new AppError(401, "Invalid or expired token", "INVALID_TOKEN"));
  }
  try {
    // A password change, reset or logout-all increments token_version and invalidates older tokens.
    // نتأكد في الداتابيز إن token_version لسه نفسه. بيتغيّر بعد تغيير الباسورد أو logout-all، فالتوكنات القديمة تبطل.
    const state = await User.getAuthState(String(decoded.user_id));
    if (!state || (state.token_version || 0) !== (decoded.tv || 0)) {
      return next(new AppError(401, "Session is no longer valid. Please log in again", "SESSION_REVOKED"));
    }
  } catch (error) {
    return next(error);
  }
  // حفظ بيانات المستخدم للـ Controller (req.user.user_id).
  req.user = decoded;
  next();
};
