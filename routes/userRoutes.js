// ================ Routes: المستخدم (User) ================
// كل المسارات هنا محمية بـ authMiddleware (لازم التوكن). المسار الكامل بيبدأ بـ /api/users

const express = require("express");
const { validate, newPassword, currentPassword } = require("../middleware/validate");
module.exports = (controller, authMiddleware) => {
  const router = express.Router();
  router.use((req, res, next) => { req.logBaseUrl = req.baseUrl; next(); });
  // عرض بيانات البروفايل.
  router.get("/profile", authMiddleware, controller.getProfile);
  // تعديل الاسم / رقم التليفون.
  router.put("/profile", authMiddleware, validate({ full_name: { optional: true, max: 200 }, phone_number: { optional: true, nullable: true, max: 32 } }), controller.updateProfile);
  // تغيير الباسورد (لازم الباسورد الحالي).
  router.put("/change-password", authMiddleware, validate({ currentPassword, newPassword }), controller.changePassword);
  return router;
};
