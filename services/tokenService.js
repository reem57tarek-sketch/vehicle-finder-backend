const crypto = require("crypto");
const jwt = require("jsonwebtoken");

function createTokenService(config, User) {
  const accessTtl = config.accessTokenTtl || 3600;
  const refreshDays = config.refreshTokenTtlDays || 30;
  const hashRefresh = (token) => crypto.createHash("sha256").update(token).digest("hex");
  async function issue(user) {
    const token = jwt.sign({ user_id: user.user_id, email: user.email, tv: user.token_version || 0 }, config.jwtSecret,
      { expiresIn: accessTtl, algorithm: "HS256" });
    const refreshToken = crypto.randomBytes(48).toString("base64url");
    await User.addRefreshToken(user.user_id, {
      hash: hashRefresh(refreshToken), expires: new Date(Date.now() + refreshDays * 86400000), created_at: new Date(),
    });
    return { token, token_type: "Bearer", expires_in: accessTtl, refresh_token: refreshToken, refresh_expires_in: refreshDays * 86400 };
  }
  return { issue, hashRefresh };
}
module.exports = { createTokenService };
