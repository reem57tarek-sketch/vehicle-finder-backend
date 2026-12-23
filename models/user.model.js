// ================ Schema: المستخدم (User) ================
// ده تعريف شكل المستخدم في MongoDB باستخدام Mongoose (بنفس نمط user.model عند المهندس):
//   - الحقول وأنواعها وقواعدها (required / trim / lowercase / enum / maxlength)
//   - Indexes
//   - تحويل (transform) بيشيل الأسرار من أي رد JSON تلقائيًا
// الملف ده بيعرّف الشكل بس. الاستعلامات نفسها (إنشاء / قراءة / تعديل) موجودة في models/User.js
const { Schema } = require("mongoose");
const { MAX_ATTEMPTS } = require("../services/otpService");

// الحقول السرّية: بتفضل في الداتابيز ويقراها الكود (login / reset بيقروا user.password_hash مباشرة)،
// لكنها بتتشال من أي serialization: res.json(user) و toJSON() و toObject().
// ملحوظة: استعلامات .lean() بترجّع object عادي وبتتخطى الـ transform، عشان كده models/User.js
// بيحدد الحقول المطلوبة (projection) في الاستعلام نفسه.
const SENSITIVE_USER_FIELDS = ["password_hash", "token_version", "refresh_tokens", "otp"];

const stripSensitiveUserFields = (_doc, ret) => {
  for (const field of SENSITIVE_USER_FIELDS) delete ret[field];
  delete ret.__v;
  return ret;
};

// أغراض الكود: verify = تفعيل الحساب، reset = استعادة الباسورد
const OTP_PURPOSES = ["verify", "reset"];

/*
  كود الـ OTP الحالي للمستخدم (واحد بس في نفس الوقت).
  بنخزّن هاش الكود (HMAC) مش الكود نفسه. _id: false لأنه سجل واحد جوا المستخدم مش عنصر في قايمة.
  كل الحقول required جواه، فمفيش كود نص مكتوب ينحفظ.
*/
const otpSchema = new Schema(
  {
    purpose: { type: String, enum: OTP_PURPOSES, required: true },
    hash: { type: String, required: true },
    expires: { type: Date, required: true },
    attempts: { type: Number, default: 0, min: 0, max: MAX_ATTEMPTS },
    sent_at: { type: Date, required: true },
  },
  { _id: false },
);

// جلسة واحدة (Refresh token). بنخزّن الهاش بس، والتوكن نفسه بيروح للمستخدم مرة واحدة.
const refreshTokenSchema = new Schema(
  {
    hash: { type: String, required: true },
    expires: { type: Date, required: true },
    created_at: { type: Date, required: true },
  },
  { _id: false },
);

const userSchema = new Schema(
  {
    full_name: {
      type: String,
      trim: true,
      required: true,
      maxlength: 200,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      required: true,
      maxlength: 254,
      // الـ unique index معرّف تحت (users_email_unique) عشان يتجاهل حالة الحروف.
    },
    phone_number: {
      type: String,
      trim: true,
      maxlength: 32,
      default: null,
    },
    password_hash: {
      type: String,
      required: true,
    },
    is_email_verified: { type: Boolean, default: false },

    // بيزيد بعد تغيير الباسورد أو logout-all، فكل التوكنات القديمة تبطل (authMiddleware بيقارن بيه).
    token_version: { type: Number, default: 0, min: 0 },

    refresh_tokens: { type: [refreshTokenSchema], default: [] },

    // مفيش default: المستخدم من غير كود شغّال بيعتبر مفيش كود (otp غايب).
    otp: { type: otpSchema, default: undefined },
  },
  {
    // أسماء الحقول created_at / updated_at زي ما هي في الداتابيز الحالية، فمفيش داعي لتحويل بيانات قديمة.
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    versionKey: false,
    collection: "users",
    // الـ indexes بتتعمل مرة واحدة من config/db.js مش تلقائيًا مع كل تشغيل.
    autoIndex: false,
    toJSON: { transform: stripSensitiveUserFields },
    toObject: { transform: stripSensitiveUserFields },
  },
);

// الإيميل unique من غير حساسية حروف (A@x.com = a@x.com). collation لازم يتطابق مع الاستعلامات في models/User.js.
userSchema.index(
  { email: 1 },
  { name: "users_email_unique", unique: true, collation: { locale: "en", strength: 2 } },
);
// بحث سريع بالـ refresh token (في refresh و logout).
userSchema.index({ "refresh_tokens.hash": 1 }, { name: "users_refresh_token" });

module.exports = { userSchema, SENSITIVE_USER_FIELDS, OTP_PURPOSES };
