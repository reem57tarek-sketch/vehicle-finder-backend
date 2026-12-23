// ================ الاتصال بقاعدة البيانات (MongoDB عن طريق Mongoose) ================
// الملف ده بس بيدير الاتصال وتجهيز الـ Model. مفيهوش منطق أعمال، ده شغل models/User.js.
const mongoose = require("mongoose");
const logger = require("../utils/logger");
const { modelNames } = require("../models");
const { userSchema } = require("../models/user.model");

function createDatabase(config) {
  let connection;
  let UserModel;
  // بنتصل مرة واحدة بس ونفضل نستخدم نفس الاتصال (حتى لو جه طلبات كتير في نفس الوقت).
  let initialization;

  async function open() {
    // اتصال جديد في كل محاولة: لو المحاولة فشلت نقفلها وناخد محاولة نضيفة بعدين.
    const attempt = mongoose.createConnection();
    // بنحفظه من البداية عشان close() يقدر يقطع المحاولة لو السيرفر اتقفل وهي لسه شغالة.
    connection = attempt;
    try {
      await attempt.openUri(config.mongoUri, {
        dbName: config.mongoDbName, maxPoolSize: config.dbPoolMax, serverSelectionTimeoutMS: config.dbTimeout,
        connectTimeoutMS: config.dbTimeout, socketTimeoutMS: config.dbTimeout,
        waitQueueTimeoutMS: config.dbTimeout, appName: "vehicle-finder-backend",
        bufferCommands: false, autoIndex: false,
      });
      // ربط الـ Schema بالاتصال (بيطلع Model اسمه User على collection اسمه users).
      const Model = attempt.model(modelNames.user, userSchema);
      // إنشاء الـ Indexes (لو موجودة بنفس الإعدادات مبيحصلش حاجة).
      await Model.createIndexes();
      UserModel = Model;
      logger.info("database.ready", { engine: "mongodb", orm: "mongoose" });
    } catch (error) {
      if (connection === attempt) connection = undefined;
      await attempt.close().catch(() => {});
      throw error;
    }
  }

  async function ready() {
    if (!initialization) initialization = open().catch((error) => { initialization = undefined; throw error; });
    await initialization;
  }

  return {
    // بترجّع Mongoose Model للمستخدمين (بيستخدمه models/User.js).
    async users() { await ready(); return UserModel; },
    // فحص الجاهزية لـ /health.
    async check() { await ready(); await connection.db.command({ ping: 1 }); },
    async close() {
      initialization?.catch(() => {});
      // لو الاتصال لسه بيحاول (الداتابيز مش رادّة)، بنقطع المحاولة بالقوة بدل ما نستنى انتهاء المهلة.
      await connection?.getClient?.()?.close(true).catch(() => {});
      await connection?.close().catch(() => {});
    },
  };
}
module.exports = { createDatabase };
