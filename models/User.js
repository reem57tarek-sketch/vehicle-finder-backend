const { ObjectId } = require("mongodb");
const { MAX_ATTEMPTS } = require("../services/otpService");

const publicFields = { _id: 1, full_name: 1, email: 1, phone_number: 1, is_email_verified: 1, created_at: 1 };
const sessionFields = { ...publicFields, token_version: 1 };
const emailOptions = { collation: { locale: "en", strength: 2 } };
const MAX_SESSIONS = 10;

function serialize(document) {
  if (!document) return undefined;
  const { _id, ...fields } = document;
  return { user_id: _id.toString(), ...fields };
}
function idFilter(id) { return typeof id === "string" && /^[a-f0-9]{24}$/i.test(id) ? { _id: new ObjectId(id) } : null; }

function createUserModel(database) {
  async function findId(id, projection) {
    const filter = idFilter(id);
    if (!filter) return undefined;
    return serialize(await (await database.users()).findOne(filter, { projection }));
  }
  // Applies MongoDB update operators and always refreshes updated_at.
  async function change(filter, operations, projection = publicFields, returnDocument = "after") {
    if (!filter) return undefined;
    return serialize(await (await database.users()).findOneAndUpdate(filter,
      { ...operations, $set: { ...operations.$set, updated_at: new Date() } },
      { returnDocument, includeResultMetadata: false, projection }));
  }
  const withId = (id, extra = {}) => { const filter = idFilter(id); return filter ? { ...filter, ...extra } : null; };

  return {
    getUserById: (id) => findId(id, publicFields),
    // Used by the auth middleware to reject tokens issued before a password change or logout-all.
    getAuthState: (id) => findId(id, { _id: 1, token_version: 1 }),
    async getUserByEmail(email) { return serialize(await (await database.users()).findOne({ email }, emailOptions)); },
    async createUser(data) {
      const document = { full_name: data.full_name, email: data.email.trim().toLowerCase(), phone_number: data.phone_number || null,
        password_hash: data.password_hash, is_email_verified: false, token_version: 0, refresh_tokens: [],
        created_at: new Date(), updated_at: new Date() };
      const { insertedId } = await (await database.users()).insertOne(document);
      return findId(insertedId.toString(), publicFields);
    },
    // Re-registering an email that was never verified replaces the abandoned details.
    refreshUnverified: (id, fields) => change(withId(id, { is_email_verified: { $ne: true } }), { $set: fields }, { _id: 1 }),

    setOtp: (id, otp) => change(idFilter(id), { $set: { otp } }, { _id: 1 }),
    clearOtp: (id) => change(idFilter(id), { $unset: { otp: "" } }, { _id: 1 }),
    bumpOtpAttempts: (id, hash) => change(withId(id, { "otp.hash": hash }), { $inc: { "otp.attempts": 1 } }, { _id: 1 }),
    // Atomically consumes a valid, unexpired code. Only one concurrent request can succeed.
    consumeOtp: (id, purpose, hash, set = {}) => change(withId(id, {
      "otp.purpose": purpose, "otp.hash": hash, "otp.expires": { $gt: new Date() }, "otp.attempts": { $lt: MAX_ATTEMPTS },
    }), { $set: set, $unset: { otp: "" } }, sessionFields),

    addRefreshToken: (id, entry) => change(idFilter(id),
      { $push: { refresh_tokens: { $each: [entry], $slice: -MAX_SESSIONS } } }, { _id: 1 }),
    // Refresh tokens are single use: the stored hash is removed before a new pair is issued.
    async consumeRefreshToken(hash) {
      const document = await (await database.users()).findOneAndUpdate({ "refresh_tokens.hash": hash },
        { $pull: { refresh_tokens: { hash } } },
        { returnDocument: "before", includeResultMetadata: false, projection: { ...sessionFields, refresh_tokens: 1 } });
      if (!document) return undefined;
      const entry = (document.refresh_tokens || []).find((item) => item.hash === hash);
      if (!entry || new Date(entry.expires) <= new Date()) return undefined;
      const { refresh_tokens, ...user } = document;
      return serialize(user);
    },
    revokeRefreshToken: (hash) => change({ "refresh_tokens.hash": hash }, { $pull: { refresh_tokens: { hash } } }, { _id: 1 }),
    revokeAllSessions: (id) => change(idFilter(id), { $inc: { token_version: 1 }, $set: { refresh_tokens: [] } }, { _id: 1, token_version: 1 }),

    // Setting a new password revokes every existing access and refresh token.
    setPassword: (id, hash) => change(idFilter(id), { $inc: { token_version: 1 }, $unset: { otp: "" },
      $set: { password_hash: hash, refresh_tokens: [] } }, { _id: 1, email: 1, token_version: 1 }),
    updatePassword: (id, hash, currentHash) => change(withId(id, { password_hash: currentHash }),
      { $inc: { token_version: 1 }, $unset: { otp: "" }, $set: { password_hash: hash, refresh_tokens: [] } },
      { _id: 1, email: 1, token_version: 1 }),
    getPasswordHash: (id) => findId(id, { _id: 1, password_hash: 1 }),
    updateUser: (id, fields) => change(idFilter(id), { $set: fields }),
  };
}
module.exports = { createUserModel };
