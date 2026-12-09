const express = require("express");
const { validate, newPassword, currentPassword } = require("../middleware/validate");
module.exports = (controller, authMiddleware) => {
  const router = express.Router();
  router.use((req, res, next) => { req.logBaseUrl = req.baseUrl; next(); });
  router.get("/profile", authMiddleware, controller.getProfile);
  router.put("/profile", authMiddleware, validate({ full_name: { optional: true, max: 200 }, phone_number: { optional: true, nullable: true, max: 32 } }), controller.updateProfile);
  router.put("/change-password", authMiddleware, validate({ currentPassword, newPassword }), controller.changePassword);
  return router;
};
