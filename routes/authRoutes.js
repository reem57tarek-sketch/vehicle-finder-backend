const express = require("express");
const { validate, email, otp, refreshToken, newPassword, currentPassword } = require("../middleware/validate");
module.exports = (controller, authMiddleware = (req, res, next) => next()) => {
  const router = express.Router();
  router.use((req, res, next) => { req.logBaseUrl = req.baseUrl; next(); });
  router.post("/register", validate({ full_name: { max: 200 }, email, password: newPassword, phone_number: { optional: true, nullable: true, max: 32 } }), controller.register);
  router.post("/verify-otp", validate({ email, otp }), controller.verifyOtp);
  router.post("/resend-verification", validate({ email }), controller.resendVerification);
  router.post("/login", validate({ email, password: currentPassword }), controller.login);
  router.post("/refresh", validate({ refresh_token: refreshToken }), controller.refresh);
  router.post("/logout", validate({ refresh_token: refreshToken }), controller.logout);
  router.post("/logout-all", authMiddleware, controller.logoutAll);
  router.post("/forgot-password", validate({ email }), controller.forgotPassword);
  router.post("/reset-password", validate({ email, otp, newPassword }), controller.resetPassword);
  return router;
};
