const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { MongoClient } = require("mongodb");
const { createDatabase } = require("../config/db");
const { createApp } = require("../app");

// Needs a real MongoDB: TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test
test("MongoDB account lifecycle: OTP, tokens, revocation, uniqueness", { skip: !process.env.TEST_MONGODB_URI }, async (t) => {
  const name = `vehicle_test_${crypto.randomBytes(8).toString("hex")}`;
  const config = { mongoUri: process.env.TEST_MONGODB_URI, mongoDbName: name, dbTimeout: 3000, dbPoolMax: 5,
    jwtSecret: "mongo-integration-test-secret-more-than-32-bytes", corsOrigins: [], baseUrl: "https://api.example.com",
    bcryptCost: 4, otpResendCooldownSeconds: 0, rateLimitPerAccount: 1000, rateLimitPerIp: 10000 };
  const database = createDatabase(config);
  t.after(async () => {
    await database.close();
    const admin = new MongoClient(process.env.TEST_MONGODB_URI);
    try { await admin.db(name).dropDatabase(); } finally { await admin.close(); }
  });
  const sent = [];
  const server = createApp({ config, database, emailService: { sendEmail: async (mail) => sent.push(mail) } }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  async function request(path, body, method = "POST", token) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json() };
  }
  const code = () => sent.at(-1).text.match(/: (\d{6})/)[1];
  assert.equal((await request("/health", null, "GET")).status, 200);
  const credentials = { email: "mongo@example.com", password: "Password123" };
  assert.equal((await request("/api/auth/register", { ...credentials, full_name: "Mongo User" })).status, 201);
  assert.equal((await request("/api/auth/login", credentials)).body.code, "EMAIL_NOT_VERIFIED");
  assert.equal((await request("/api/auth/verify-otp", { email: credentials.email, otp: "000000" })).status, 400);
  const verified = await request("/api/auth/verify-otp", { email: credentials.email, otp: code() });
  assert.equal(verified.status, 200);
  assert.match(verified.body.user.user_id, /^[a-f0-9]{24}$/);
  assert.ok(!JSON.stringify(verified.body).includes("password_hash"));
  assert.equal((await request("/api/auth/verify-otp", { email: credentials.email, otp: code() })).status, 400, "code is single use");
  const token = verified.body.token;
  assert.equal((await request("/api/users/profile", null, "GET", token)).status, 200);
  assert.equal((await request("/api/users/profile", { phone_number: null }, "PUT", token)).body.user.phone_number, null);

  const refreshed = await request("/api/auth/refresh", { refresh_token: verified.body.refresh_token });
  assert.equal(refreshed.status, 200);
  assert.equal((await request("/api/auth/refresh", { refresh_token: verified.body.refresh_token })).status, 401);

  await request("/api/auth/forgot-password", { email: credentials.email });
  const reset = code();
  assert.equal((await request("/api/auth/reset-password", { ...credentials, otp: reset, newPassword: "NewPassword456" })).status, 200);
  assert.equal((await request("/api/auth/reset-password", { ...credentials, otp: reset, newPassword: "Another12345" })).status, 400);
  assert.equal((await request("/api/users/profile", null, "GET", token)).status, 401, "reset revokes old access tokens");
  assert.equal((await request("/api/auth/refresh", { refresh_token: refreshed.body.refresh_token })).status, 401, "reset revokes refresh tokens");
  const login = await request("/api/auth/login", { ...credentials, password: "NewPassword456" });
  assert.equal(login.status, 200);
  const changed = await request("/api/users/change-password", { currentPassword: "NewPassword456", newPassword: "Changed12345" }, "PUT", login.body.token);
  assert.equal(changed.status, 200);
  assert.equal((await request("/api/users/profile", null, "GET", login.body.token)).status, 401);
  assert.equal((await request("/api/users/profile", null, "GET", changed.body.token)).status, 200);
  assert.equal((await request("/api/auth/logout-all", {}, "POST", changed.body.token)).status, 200);
  assert.equal((await request("/api/users/profile", null, "GET", changed.body.token)).status, 401);

  const User = await database.users();
  // insert مباشر بالـ driver (بيتخطى الـ Schema) عشان نتأكد إن الـ unique index شغال حتى لو اختلفت حالة الحروف.
  await assert.rejects(User.collection.insertOne({ email: "MONGO@example.com" }), { code: 11000 });
  assert.equal((await request("/api/auth/register", { ...credentials, full_name: "Duplicate" })).status, 201, "existing emails are not revealed");
});
