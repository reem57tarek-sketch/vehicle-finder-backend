// ================ Controller: المستخدم (User) ================
// الـ endpoints هنا محمية، فالـ authMiddleware قبلها بيحط req.user (صاحب التوكن).

const bcrypt = require("bcryptjs");
const AppError = require("../utils/AppError");
const { createTokenService } = require("../services/tokenService");
const { publicUser } = require("./authController");

function createUserController(User, config = {}) {
  const tokens = createTokenService(config, User);
  const cost = config.bcryptCost || 10;

  // عرض البروفايل: بنجيب المستخدم بالـ id اللي في التوكن (مش من الطلب) فمحدش يشوف بيانات غيره.
  const getProfile = async (req, res, next) => {
    try {
      const user = await User.getUserById(String(req.user.user_id));
      if (!user) throw new AppError(404, "User not found", "USER_NOT_FOUND");
      return res.status(200).json({ message: "Profile retrieved successfully", user: publicUser(user) });
    } catch (error) {
      return next(error);
    }
  };

  // تعديل الاسم والتليفون بس. القيمة الفاضية للتليفون بتمسحه.
  const updateProfile = async (req, res, next) => {
    try {
      const { full_name, phone_number } = req.body;
      const fields = {};
      if (full_name !== undefined) fields.full_name = full_name.trim();
      // null or "" clears the phone number.
      if (phone_number !== undefined) fields.phone_number = phone_number ? phone_number.trim() : null;
      if (!Object.keys(fields).length) throw new AppError(400, "Please provide full_name or phone_number", "VALIDATION_ERROR");
      const user = await User.updateUser(String(req.user.user_id), fields);
      if (!user) throw new AppError(404, "User not found", "USER_NOT_FOUND");
      return res.status(200).json({ message: "Profile updated successfully", user: publicUser(user) });
    } catch (error) {
      return next(error);
    }
  };

  // تغيير الباسورد: نتأكد من الحالي ← الجديد لازم يختلف ← هاش جديد ← كل الجلسات القديمة تتلغي ← نرجّع توكنات جديدة عشان الجهاز ده يفضل مسجّل.
  const changePassword = async (req, res, next) => {
    try {
      const { currentPassword, newPassword } = req.body;
      const id = String(req.user.user_id);
      const stored = await User.getPasswordHash(id);
      if (!stored) throw new AppError(404, "User not found", "USER_NOT_FOUND");
      if (!(await bcrypt.compare(currentPassword, stored.password_hash))) {
        throw new AppError(400, "Current password is incorrect", "INCORRECT_PASSWORD");
      }
      if (currentPassword === newPassword) throw new AppError(400, "New password must be different from the current password", "VALIDATION_ERROR");
      const updated = await User.updatePassword(id, await bcrypt.hash(newPassword, cost), stored.password_hash);
      if (!updated) throw new AppError(409, "Password changed during this request. Please try again.", "PASSWORD_CHANGED");
      // Every old session was revoked; return a fresh pair so this device stays signed in.
      return res.status(200).json({ message: "Password changed successfully", ...(await tokens.issue(updated)) });
    } catch (error) {
      return next(error);
    }
  };

  // تصدير الدوال لـ userRoutes.
  return { getProfile, updateProfile, changePassword };
}
module.exports = { createUserController };
