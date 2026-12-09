const bcrypt = require("bcryptjs");
const AppError = require("../utils/AppError");
const { MAX_ATTEMPTS, generateOtp, hashOtp, safeEqual } = require("../services/otpService");
const { otpEmail } = require("../services/emailTemplates");
const { createTokenService } = require("../services/tokenService");

const publicUser = ({ user_id, full_name, email, phone_number, is_email_verified, created_at }) =>
  ({ user_id, full_name, email, phone_number: phone_number ?? null, is_email_verified: is_email_verified === true, created_at });
const normalize = (email) => email.trim().toLowerCase();

function createAuthController(User, { sendEmail }, config) {
  const tokens = createTokenService(config, User);
  const cost = config.bcryptCost || 10;
  const otpMinutes = config.otpTtlMinutes || 10;
  const cooldownMs = (config.otpResendCooldownSeconds ?? 60) * 1000;
  // Compared against when the account does not exist so response time does not reveal it.
  const dummyHash = bcrypt.hashSync("timing-equalizer", cost);
  const invalidCode = () => new AppError(400, "Invalid or expired code", "INVALID_OTP");

  const cooledDown = (user) => !user.otp?.sent_at || Date.now() - new Date(user.otp.sent_at).getTime() >= cooldownMs;

  async function sendOtp(user, purpose) {
    const code = generateOtp();
    await User.setOtp(user.user_id, {
      purpose, hash: hashOtp(config.jwtSecret, user.email, purpose, code),
      expires: new Date(Date.now() + otpMinutes * 60 * 1000), attempts: 0, sent_at: new Date(),
    });
    try {
      await sendEmail({ to: user.email, ...otpEmail({ name: user.full_name, code, minutes: otpMinutes, purpose }) });
    } catch (error) {
      // Allow an immediate retry: do not apply the resend cooldown to a code that was never delivered.
      await User.clearOtp(user.user_id).catch(() => {});
      throw error;
    }
  }

  // Verifies a 6-digit code for the given purpose and consumes it. Throws INVALID_OTP otherwise.
  async function consumeCode(email, otp, purpose, set = {}) {
    const user = await User.getUserByEmail(email);
    const stored = user?.otp;
    if (!user || !stored || stored.purpose !== purpose) throw invalidCode();
    if (new Date(stored.expires) <= new Date() || (stored.attempts || 0) >= MAX_ATTEMPTS) throw invalidCode();
    if (!safeEqual(hashOtp(config.jwtSecret, email, purpose, otp), stored.hash)) {
      await User.bumpOtpAttempts(user.user_id, stored.hash);
      throw invalidCode();
    }
    const consumed = await User.consumeOtp(user.user_id, purpose, stored.hash, set);
    if (!consumed) throw invalidCode();
    return consumed;
  }

  const register = async (req, res, next) => {
    try {
      const { full_name, phone_number, password } = req.body;
      const email = normalize(req.body.email);
      // The same response is returned whether or not the email is already registered.
      const accepted = () => res.status(201).json({
        message: "If this email can be registered, a 6-digit verification code has been sent to it.",
        email, expires_in: otpMinutes * 60,
      });
      const passwordHash = await bcrypt.hash(password, cost);
      const existing = await User.getUserByEmail(email);
      if (existing?.is_email_verified) return accepted();
      let user;
      if (existing) {
        const fields = { full_name: full_name.trim(), phone_number: phone_number || null, password_hash: passwordHash };
        await User.refreshUnverified(existing.user_id, fields);
        if (!cooledDown(existing)) return accepted();
        user = { ...existing, ...fields };
      } else {
        try {
          user = await User.createUser({ full_name: full_name.trim(), email, phone_number: phone_number || null, password_hash: passwordHash });
        } catch (error) {
          if (error.code === 11000) return accepted(); // concurrent registration of the same email
          throw error;
        }
      }
      await sendOtp(user, "verify");
      return accepted();
    } catch (error) {
      return next(error);
    }
  };

  const verifyOtp = async (req, res, next) => {
    try {
      const email = normalize(req.body.email);
      const user = await consumeCode(email, req.body.otp, "verify", { is_email_verified: true });
      const session = await tokens.issue(user);
      return res.status(200).json({ message: "Email verified successfully", ...session, user: publicUser({ ...user, is_email_verified: true }) });
    } catch (error) {
      return next(error);
    }
  };

  const resendVerification = async (req, res, next) => {
    try {
      const user = await User.getUserByEmail(normalize(req.body.email));
      if (user && !user.is_email_verified && cooledDown(user)) await sendOtp(user, "verify");
      return res.status(200).json({ message: "If the account needs verification, a new code has been sent." });
    } catch (error) {
      return next(error);
    }
  };

  const login = async (req, res, next) => {
    try {
      const { password } = req.body;
      const user = await User.getUserByEmail(normalize(req.body.email));
      const correct = await bcrypt.compare(password, user?.password_hash || dummyHash);
      if (!user || !correct) throw new AppError(401, "Invalid email or password", "INVALID_CREDENTIALS");
      if (!user.is_email_verified) throw new AppError(403, "Please verify your email before logging in", "EMAIL_NOT_VERIFIED");
      const session = await tokens.issue(user);
      return res.status(200).json({ message: "Login successful", ...session, user: publicUser(user) });
    } catch (error) {
      return next(error);
    }
  };

  const refresh = async (req, res, next) => {
    try {
      const user = await User.consumeRefreshToken(tokens.hashRefresh(req.body.refresh_token));
      if (!user) throw new AppError(401, "Invalid or expired refresh token", "INVALID_REFRESH_TOKEN");
      return res.status(200).json({ message: "Token refreshed", ...(await tokens.issue(user)), user: publicUser(user) });
    } catch (error) {
      return next(error);
    }
  };

  const logout = async (req, res, next) => {
    try {
      await User.revokeRefreshToken(tokens.hashRefresh(req.body.refresh_token));
      return res.status(200).json({ message: "Logged out" });
    } catch (error) {
      return next(error);
    }
  };

  const logoutAll = async (req, res, next) => {
    try {
      await User.revokeAllSessions(String(req.user.user_id));
      return res.status(200).json({ message: "Logged out from all devices" });
    } catch (error) {
      return next(error);
    }
  };

  const forgotPassword = async (req, res, next) => {
    try {
      const user = await User.getUserByEmail(normalize(req.body.email));
      if (user?.is_email_verified && cooledDown(user)) await sendOtp(user, "reset");
      return res.status(200).json({ message: "If the account exists, a 6-digit reset code has been sent." });
    } catch (error) {
      return next(error);
    }
  };

  const resetPassword = async (req, res, next) => {
    try {
      const { otp, newPassword } = req.body;
      const user = await consumeCode(normalize(req.body.email), otp, "reset");
      await User.setPassword(user.user_id, await bcrypt.hash(newPassword, cost));
      return res.status(200).json({ message: "Password reset successfully. Please log in again." });
    } catch (error) {
      return next(error);
    }
  };

  return { register, verifyOtp, resendVerification, login, refresh, logout, logoutAll, forgotPassword, resetPassword };
}
module.exports = { createAuthController, publicUser };
