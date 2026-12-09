// In-memory implementation of the user model contract, used to test the HTTP flows without MongoDB.
const { MAX_ATTEMPTS } = require("../../services/otpService");
function createFakeUserModel() {
  const users = [];
  let sequence = 0;
  const clone = (user) => user && structuredClone(user);
  const byId = (id) => users.find((user) => user.user_id === id);
  const touch = (user) => { user.updated_at = new Date(); return user; };
  return {
    users,
    getUserById: async (id) => clone(byId(id)),
    getAuthState: async (id) => { const user = byId(id); return user && { user_id: user.user_id, token_version: user.token_version }; },
    getUserByEmail: async (email) => clone(users.find((user) => user.email === email)),
    async createUser(data) {
      if (users.some((user) => user.email === data.email)) throw Object.assign(new Error("duplicate"), { code: 11000 });
      const user = { user_id: String(++sequence).padStart(24, "0"), full_name: data.full_name, email: data.email, phone_number: data.phone_number || null,
        password_hash: data.password_hash, is_email_verified: false, token_version: 0, refresh_tokens: [], created_at: new Date() };
      users.push(user);
      return clone(user);
    },
    async refreshUnverified(id, fields) { const user = byId(id); if (user && !user.is_email_verified) Object.assign(user, fields); },
    async setOtp(id, otp) { touch(byId(id)).otp = otp; },
    async clearOtp(id) { delete byId(id).otp; },
    async bumpOtpAttempts(id, hash) { const user = byId(id); if (user?.otp?.hash === hash) user.otp.attempts++; },
    async consumeOtp(id, purpose, hash, set = {}) {
      const user = byId(id);
      const otp = user?.otp;
      if (!otp || otp.purpose !== purpose || otp.hash !== hash || new Date(otp.expires) <= new Date() || otp.attempts >= MAX_ATTEMPTS) return undefined;
      delete user.otp;
      Object.assign(user, set);
      return clone(user);
    },
    async addRefreshToken(id, entry) { byId(id).refresh_tokens.push(entry); },
    async consumeRefreshToken(hash) {
      const user = users.find((item) => item.refresh_tokens.some((token) => token.hash === hash));
      if (!user) return undefined;
      const entry = user.refresh_tokens.find((token) => token.hash === hash);
      user.refresh_tokens = user.refresh_tokens.filter((token) => token.hash !== hash);
      return new Date(entry.expires) > new Date() ? clone(user) : undefined;
    },
    async revokeRefreshToken(hash) { for (const user of users) user.refresh_tokens = user.refresh_tokens.filter((token) => token.hash !== hash); },
    async revokeAllSessions(id) { const user = byId(id); user.token_version++; user.refresh_tokens = []; return clone(user); },
    async setPassword(id, hash) { const user = byId(id); Object.assign(user, { password_hash: hash, refresh_tokens: [] }); user.token_version++; delete user.otp; return clone(user); },
    async updatePassword(id, hash, currentHash) {
      const user = byId(id);
      if (!user || user.password_hash !== currentHash) return undefined;
      Object.assign(user, { password_hash: hash, refresh_tokens: [] }); user.token_version++; delete user.otp;
      return clone(user);
    },
    getPasswordHash: async (id) => { const user = byId(id); return user && { user_id: id, password_hash: user.password_hash }; },
    async updateUser(id, fields) { const user = byId(id); if (!user) return undefined; Object.assign(user, fields); return clone(user); },
  };
}
module.exports = { createFakeUserModel };
