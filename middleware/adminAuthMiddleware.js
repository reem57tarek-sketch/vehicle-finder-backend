
const jwt = require("jsonwebtoken");
const AppError = require("../utils/AppError");

module.exports = (secret, Admin) => async (req, res, next) => {
  const match = req.headers.authorization?.match(/^Bearer\s+(\S+)$/i);

  if (!match) {
    return next(
      new AppError(401, "Admin access token is required", "ADMIN_AUTH_REQUIRED")
    );
  }

  try {
    const decoded = jwt.verify(match[1], secret, {
      algorithms: ["HS256"],
    });

    if (
      !decoded ||
      typeof decoded !== "object" ||
      typeof decoded.admin_id !== "string" ||
      !/^[a-f0-9]{24}$/i.test(decoded.admin_id)
    ) {
      throw new Error("Invalid admin claims");
    }

    const admin = await Admin.getAdminById(decoded.admin_id);

    if (!admin || !admin.is_active) {
      throw new AppError(403, "Admin account is inactive or unavailable", "ADMIN_ACCESS_DENIED");
    }

    req.admin = {
      admin_id: admin.admin_id,
      email: admin.email,
      full_name: admin.full_name,
    };

    return next();
  } catch (error) {
    if (error instanceof AppError) {
      return next(error);
    }

    return next(
      new AppError(401, "Invalid or expired admin token", "INVALID_ADMIN_TOKEN")
    );
  }
};
