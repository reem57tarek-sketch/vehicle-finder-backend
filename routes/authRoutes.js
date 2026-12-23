// ================ Routes: المصادقة (Auth) ================
// الـ Route بيحدد: العنوان + الفحص (validate / authMiddleware) + مين الـ Controller اللي ينفّذ.
// ما فيهوش منطق، بس بيوجّه. الترتيب في كل سطر: [فحص المدخلات] ثم [الـ Controller].
// المسارات الكاملة بتبدأ بـ /api/auth

const express = require("express");
const { validate, email, otp, refreshToken, newPassword, currentPassword } = require("../middleware/validate");
module.exports = (controller, authMiddleware = (req, res, next) => next()) => {
  const router = express.Router();
  router.use((req, res, next) => { req.logBaseUrl = req.baseUrl; next(); });
  // تسجيل حساب جديد ← بيبعت كود OTP على الإيميل.
  router.post("/register", validate({ full_name: { max: 200 }, email, password: newPassword, phone_number: { optional: true, nullable: true, max: 32 } }), controller.register);
  // تفعيل الحساب بالكود ← بيرجّع التوكن.
  router.post("/verify-otp", validate({ email, otp }), controller.verifyOtp);
  // إعادة إرسال كود التفعيل.
  router.post("/resend-verification", validate({ email }), controller.resendVerification);
  // تسجيل الدخول (لازم الحساب يكون متفعّل).
  router.post("/login", validate({ email, password: currentPassword }), controller.login);
  // تجديد التوكن بالـ refresh token.
  router.post("/refresh", validate({ refresh_token: refreshToken }), controller.refresh);
  // خروج من الجهاز الحالي.
  router.post("/logout", validate({ refresh_token: refreshToken }), controller.logout);
  // خروج من كل الأجهزة (محمي بالتوكن authMiddleware).
  router.post("/logout-all", authMiddleware, controller.logoutAll);
  // نسيت الباسورد ← بيبعت كود على الإيميل.
  router.post("/forgot-password", validate({ email }), controller.forgotPassword);
  // تغيير الباسورد بالكود (الإيميل + الكود + الباسورد الجديد).
  router.post("/reset-password", validate({ email, otp, newPassword }), controller.resetPassword);
  return router;
};
