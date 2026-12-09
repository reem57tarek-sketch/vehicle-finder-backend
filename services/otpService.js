const crypto = require("crypto");

const MAX_ATTEMPTS = 5;
// 6 digits from a CSPRNG, zero padded.
const generateOtp = () => String(crypto.randomInt(0, 1000000)).padStart(6, "0");
// Keyed hash so a leaked database cannot be used to brute-force the 1,000,000 possible codes offline.
const hashOtp = (secret, email, purpose, code) =>
  crypto.createHmac("sha256", secret).update(`${purpose}:${email}:${code}`).digest("hex");
function safeEqual(a, b) {
  const left = Buffer.from(String(a)), right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}
module.exports = { MAX_ATTEMPTS, generateOtp, hashOtp, safeEqual };
