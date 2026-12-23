// ================ Controller: المصادقة (Auth) ================
// هنا منطق الأعمال: كل دالة بتمثل endpoint. الشكل الثابت لكل دالة:
//   1) خد البيانات من req.body (اتفحصت قبل كده في validate)
//   2) كلّم الـ Model / الـ Services (الداتابيز، الإيميل، التوكن)
//   3) ابعت الرد res.json(...)
//   4) أي خطأ ← try/catch ← next(error) ← errorHandler
// الـ Services المستخدمة: otpService (الكود) + tokenService (التوكن) + emailService (الإيميل) + User Model (الداتابيز).

const bcrypt = require("bcryptjs");
const AppError = require("../utils/AppError");
const { MAX_ATTEMPTS, generateOtp, hashOtp, safeEqual } = require("../services/otpService");
const { otpEmail } = require("../services/emailTemplates");
const { createTokenService } = require("../services/tokenService");

// بنرجّع للمستخدم بياناته الآمنة بس (من غير باسورد ولا أكواد).
const publicUser = ({ user_id, full_name, email, phone_number, is_email_verified, created_at }) =>
  ({ user_id, full_name, email, phone_number: phone_number ?? null, is_email_verified: is_email_verified === true, created_at });
// توحيد الإيميل (حروف صغيرة ومن غير مسافات).
const normalize = (email) => email.trim().toLowerCase();

// بنستقبل الـ Model والإيميل والـ config من app.js.
function createAuthController(User, { sendEmail }, config) {
  const tokens = createTokenService(config, User);
  const cost = config.bcryptCost || 10;
  const otpMinutes = config.otpTtlMinutes || 10;
  const cooldownMs = (config.otpResendCooldownSeconds ?? 60) * 1000;
  // Compared against when the account does not exist so response time does not reveal it.
  // هاش وهمي للمقارنة لما الحساب مش موجود، عشان زمن الرد ما يكشفش إن الإيميل مسجّل ولا لأ.
  const dummyHash = bcrypt.hashSync("timing-equalizer", cost);
  const invalidCode = () => new AppError(400, "Invalid or expired code", "INVALID_OTP");

  const cooledDown = (user) => !user.otp?.sent_at || Date.now() - new Date(user.otp.sent_at).getTime() >= cooldownMs;

  // توليد كود 6 أرقام ← تخزين الهاش بتاعه في الداتابيز (مش الكود نفسه) ← إرساله بالإيميل. لو الإرسال فشل بنمسحه عشان يقدر يحاول تاني.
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
  // التحقق من الكود: موجود؟ لسه صالح؟ محاولاته أقل من 5؟ صح؟ ← بيتحرق (يتستخدم مرة واحدة). غير كده INVALID_OTP.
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

  // تسجيل: هاش الباسورد (bcrypt) ← إنشاء الحساب (غير متفعّل) ← إرسال كود التفعيل. الرد واحد دايمًا عشان ما نكشفش مين مسجّل.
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

  // تفعيل الحساب بالكود ← إصدار التوكن (دخول مباشر بعد التفعيل).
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

  // إعادة إرسال كود التفعيل (بشرط مرّ وقت الانتظار 60 ثانية).
  const resendVerification = async (req, res, next) => {
    try {
      const user = await User.getUserByEmail(normalize(req.body.email));
      if (user && !user.is_email_verified && cooledDown(user)) await sendOtp(user, "verify");
      return res.status(200).json({ message: "If the account needs verification, a new code has been sent." });
    } catch (error) {
      return next(error);
    }
  };

  // دخول: مقارنة الباسورد ← لازم الإيميل يكون متفعّل ← إصدار التوكن. الخطأ واحد لو الإيميل أو الباسورد غلط.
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

  // تجديد: الـ refresh token بيتستخدم مرة واحدة، ويتصدر زوج توكنات جديد.
  const refresh = async (req, res, next) => {
    try {
      const user = await User.consumeRefreshToken(tokens.hashRefresh(req.body.refresh_token));
      if (!user) throw new AppError(401, "Invalid or expired refresh token", "INVALID_REFRESH_TOKEN");
      return res.status(200).json({ message: "Token refreshed", ...(await tokens.issue(user)), user: publicUser(user) });
    } catch (error) {
      return next(error);
    }
  };

  // خروج من الجهاز ده: إلغاء الـ refresh token بتاعه.
  const logout = async (req, res, next) => {
    try {
      await User.revokeRefreshToken(tokens.hashRefresh(req.body.refresh_token));
      return res.status(200).json({ message: "Logged out" });
    } catch (error) {
      return next(error);
    }
  };

  // خروج من كل الأجهزة (بيحتاج توكن): بيزوّد token_version فكل التوكنات القديمة تبطل.
  const logoutAll = async (req, res, next) => {
    try {
      await User.revokeAllSessions(String(req.user.user_id));
      return res.status(200).json({ message: "Logged out from all devices" });
    } catch (error) {
      return next(error);
    }
  };

  // نسيت الباسورد: لو الحساب موجود ومتفعّل بنبعت كود reset. الرد واحد دايمًا.
  const forgotPassword = async (req, res, next) => {
    try {
      const user = await User.getUserByEmail(normalize(req.body.email));
      if (user?.is_email_verified && cooledDown(user)) await sendOtp(user, "reset");
      return res.status(200).json({ message: "If the account exists, a 6-digit reset code has been sent." });
    } catch (error) {
      return next(error);
    }
  };

  // تغيير الباسورد بالكود ← هاش جديد ← كل الجلسات القديمة بتتلغي (token_version بيزيد وrefresh_tokens بتتفضّى).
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

  // تصدير الدوال عشان authRoutes يربطها بالمسارات.
  return { register, verifyOtp, resendVerification, login, refresh, logout, logoutAll, forgotPassword, resetPassword };
}
module.exports = { createAuthController, publicUser };
