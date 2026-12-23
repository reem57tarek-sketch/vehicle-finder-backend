// ================ Service: كود التفعيل (OTP) ================
// توليد كود 6 أرقام وتخزينه كهاش (HMAC) مش كنص، فلو الداتابيز اتسرّبت الكود ما يتعرفش.

const crypto = require("crypto");

// أقصى عدد محاولات غلط للكود الواحد (5).
const MAX_ATTEMPTS = 5;
// 6 digits from a CSPRNG, zero padded.
// توليد كود عشوائي آمن.
const generateOtp = () => String(crypto.randomInt(0, 1000000)).padStart(6, "0");
// Keyed hash so a leaked database cannot be used to brute-force the 1,000,000 possible codes offline.
// الهاش بيعتمد على JWT_SECRET + الإيميل + الغرض (verify/reset) + الكود.
const hashOtp = (secret, email, purpose, code) =>
  crypto.createHmac("sha256", secret).update(`${purpose}:${email}:${code}`).digest("hex");
// مقارنة آمنة ضد هجمات قياس الزمن.
function safeEqual(a, b) {
  const left = Buffer.from(String(a)), right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}
module.exports = { MAX_ATTEMPTS, generateOtp, hashOtp, safeEqual };
