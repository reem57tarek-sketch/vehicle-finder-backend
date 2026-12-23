// ================ Model: المستخدم (User) - طبقة الاستعلامات ================
// الطبقة الوحيدة اللي بتكلّم MongoDB. الـ Controller ما بيكتبش استعلامات، بينادي دوال من هنا.
// شكل المستخدم (الحقول والقواعد والـ indexes) متعرّف في models/user.model.js.
// الاستعلامات هنا بترجّع objects عادية (.lean()) وفيها user_id كنص بدل _id.
const { ObjectId } = require("mongoose").Types;
const { MAX_ATTEMPTS } = require("../services/otpService");

// الحقول اللي مسموح تتقرأ للعرض (من غير الباسورد).
const publicFields = { _id: 1, full_name: 1, email: 1, phone_number: 1, is_email_verified: 1, created_at: 1 };
const sessionFields = { ...publicFields, token_version: 1 };
// الإيميل بيتقارن من غير حساسية حروف (لازم يطابق الـ index في user.model.js).
const emailCollation = { locale: "en", strength: 2 };
const MAX_SESSIONS = 10;

// بيحوّل _id بتاع Mongo إلى user_id كنص.
function serialize(document) {
  if (!document) return undefined;
  const { _id, ...fields } = document;
  return { user_id: _id.toString(), ...fields };
}
// بيتأكد إن الـ id شكله صحيح (24 حرف) قبل ما نستعلم، لحماية من القيم الغلط.
function idFilter(id) { return typeof id === "string" && /^[a-f0-9]{24}$/i.test(id) ? { _id: new ObjectId(id) } : null; }

// بنبني الـ Model فوق الاتصال بالداتابيز.
function createUserModel(database) {
  async function findId(id, projection) {
    const filter = idFilter(id);
    if (!filter) return undefined;
    const User = await database.users();
    return serialize(await User.findOne(filter).select(projection).lean());
  }
  // دالة مساعدة للتعديل: بتعدّل وبترجّع المستند (updated_at بيتحدّث تلقائيًا من الـ Schema).
  async function change(filter, operations, projection = publicFields, returnDocument = "after") {
    if (!filter) return undefined;
    const User = await database.users();
    return serialize(await User.findOneAndUpdate(filter, operations,
      { returnDocument, projection, runValidators: true }).lean());
  }
  const withId = (id, extra = {}) => { const filter = idFilter(id); return filter ? { ...filter, ...extra } : null; };

  return {
    // قراءة المستخدم: بالـ id أو بالإيميل (من غير حساسية حروف).
    getUserById: (id) => findId(id, publicFields),
    // بيستخدمه authMiddleware لرفض التوكنات اللي اتصدرت قبل تغيير الباسورد أو logout-all.
    getAuthState: (id) => findId(id, { _id: 1, token_version: 1 }),
    async getUserByEmail(email) {
      const User = await database.users();
      return serialize(await User.findOne({ email }).collation(emailCollation).lean());
    },
    // إنشاء مستخدم جديد: غير متفعّل، وبدون جلسات. القواعد (required / trim / lowercase) من الـ Schema.
    async createUser(data) {
      const User = await database.users();
      const created = await User.create({ full_name: data.full_name, email: data.email, phone_number: data.phone_number || null,
        password_hash: data.password_hash });
      return findId(created._id.toString(), publicFields);
    },
    // لو حد سجّل بإيميل مش متفعّل قبل كده، بنستبدل بياناته القديمة.
    refreshUnverified: (id, fields) => change(withId(id, { is_email_verified: { $ne: true } }), { $set: fields }, { _id: 1 }),

    // دوال الـ OTP: تخزين الكود (هاش) / مسحه / عدّ المحاولات الغلط / استهلاكه مرة واحدة بشكل atomic.
    setOtp: (id, otp) => change(idFilter(id), { $set: { otp } }, { _id: 1 }),
    clearOtp: (id) => change(idFilter(id), { $unset: { otp: "" } }, { _id: 1 }),
    bumpOtpAttempts: (id, hash) => change(withId(id, { "otp.hash": hash }), { $inc: { "otp.attempts": 1 } }, { _id: 1 }),
    // بيستهلك كود صالح لم ينتهِ. طلب واحد بس من الطلبات المتزامنة هو اللي ينجح.
    consumeOtp: (id, purpose, hash, set = {}) => change(withId(id, {
      "otp.purpose": purpose, "otp.hash": hash, "otp.expires": { $gt: new Date() }, "otp.attempts": { $lt: MAX_ATTEMPTS },
    }), { ...(Object.keys(set).length ? { $set: set } : {}), $unset: { otp: "" } }, sessionFields),

    // دوال الجلسات: إضافة refresh token (آخر 10 جلسات بس)، استهلاكه مرة واحدة، إلغاؤه، أو إلغاء كل الجلسات.
    addRefreshToken: (id, entry) => change(idFilter(id),
      { $push: { refresh_tokens: { $each: [entry], $slice: -MAX_SESSIONS } } }, { _id: 1 }),
    // الـ refresh token بيتستخدم مرة واحدة: الهاش بيتشال قبل ما يتصدر زوج جديد.
    async consumeRefreshToken(hash) {
      const User = await database.users();
      const document = await User.findOneAndUpdate({ "refresh_tokens.hash": hash },
        { $pull: { refresh_tokens: { hash } } },
        { returnDocument: "before", projection: { ...sessionFields, refresh_tokens: 1 } }).lean();
      if (!document) return undefined;
      const entry = (document.refresh_tokens || []).find((item) => item.hash === hash);
      if (!entry || new Date(entry.expires) <= new Date()) return undefined;
      const { refresh_tokens, ...user } = document;
      return serialize(user);
    },
    revokeRefreshToken: (hash) => change({ "refresh_tokens.hash": hash }, { $pull: { refresh_tokens: { hash } } }, { _id: 1 }),
    revokeAllSessions: (id) => change(idFilter(id), { $inc: { token_version: 1 }, $set: { refresh_tokens: [] } }, { _id: 1, token_version: 1 }),

    // تغيير الباسورد: بيزوّد token_version ويمسح كل refresh tokens، فكل التوكنات القديمة تبطل.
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
