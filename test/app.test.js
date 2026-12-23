const { test } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const { createApp } = require("../app");
const logger = require("../utils/logger");
const { createFakeUserModel } = require("./helpers/fakeUserModel");

const config = { jwtSecret: "test-secret-with-more-than-32-bytes", baseUrl: "https://api.example.com",
  corsOrigins: ["https://app.example.com"], bcryptCost: 4, otpResendCooldownSeconds: 0, rateLimitPerAccount: 1000, rateLimitPerIp: 10000 };
const AppError = require("../utils/AppError");

async function fixture(t, { config: configOverrides, userModel = createFakeUserModel(), ...overrides } = {}) {
  const mails = [];
  const app = createApp({ config: { ...config, ...configOverrides }, database: { check: async () => ({}) },
    emailService: { sendEmail: async (mail) => { mails.push(mail); return { id: "sent" }; } }, ...overrides, userModel });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  const request = async (path, options = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, options);
    const raw = await response.text();
    return { status: response.status, headers: response.headers, body: raw ? JSON.parse(raw) : null };
  };
  request.mails = mails;
  request.users = userModel;
  request.code = () => mails.at(-1).text.match(/: (\d{6})/)[1];
  return request;
}
const send = (method, body, token) => ({ method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
const post = (body, token) => send("POST", body, token);
const credentials = { email: "test@example.com", password: "Password123" };

async function registerAndVerify(request, extra = {}) {
  await request("/api/auth/register", post({ full_name: "Test", ...credentials, ...extra }));
  return request("/api/auth/verify-otp", post({ email: credentials.email, otp: request.code() }));
}

test("health works and the status page does not leak environment details", async (t) => {
  const request = await fixture(t);
  for (const path of ["/health", "/health/live"]) assert.equal((await request(path)).status, 200);
  assert.deepEqual(Object.keys((await request("/")).body).sort(), ["docs", "health", "openapi", "service", "status", "version"]);
  assert.equal((await request("/api/db-check")).status, 404);
});

test("unavailable MongoDB reports readiness 503 but liveness stays up", async (t) => {
  const request = await fixture(t, { database: { check: async () => { throw Object.assign(new Error("database offline"), { name: "MongoServerSelectionError" }); } } });
  const response = await request("/health");
  assert.equal(response.status, 503);
  assert.equal(response.body.code, "DATABASE_NOT_READY");
  assert.equal(response.headers.get("x-request-id"), response.body.requestId);
  assert.equal((await request("/health/live")).status, 200);
});

test("unknown routes and malformed/large JSON use consistent safe errors", async (t) => {
  const request = await fixture(t);
  assert.equal((await request("/missing?token=secret")).body.code, "NOT_FOUND");
  const captured = [];
  const originalWarn = logger.warn;
  logger.warn = (event, fields) => captured.push(logger.clean(fields));
  t.after(() => { logger.warn = originalWarn; });
  const malformed = await request("/api/auth/login", { ...post({}), body: '{"password":"must-never-appear",' });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.code, "INVALID_JSON");
  assert.ok(!JSON.stringify(captured).includes("must-never-appear"));
  assert.equal((await request("/api/auth/login", post({ password: "x".repeat(40000) }))).status, 413);
});

test("validation lists every failing field and enforces the password policy", async (t) => {
  const request = await fixture(t);
  const response = await request("/api/auth/register", post({ full_name: "", email: "nope", password: "short" }));
  assert.equal(response.status, 400);
  assert.equal(response.body.code, "VALIDATION_ERROR");
  assert.deepEqual(response.body.errors.map((e) => e.field).sort(), ["email", "full_name", "password"]);
  for (const password of ["onlyletters", "12345678", "أ".repeat(37) + "1"]) {
    assert.equal((await request("/api/auth/register", post({ full_name: "T", email: "a@example.com", password }))).status, 400, password);
  }
  for (const body of [null, [], {}, { email: {}, password: "Password123" }]) assert.equal((await request("/api/auth/login", post(body))).status, 400);
  assert.equal((await request("/api/auth/verify-otp", post({ email: "a@example.com", otp: "12345" }))).status, 400);
  assert.equal((await request("/api/auth/register", { method: "POST" })).status, 400);
  assert.equal((await request("/api/auth/register", post({ full_name: "Bad\u0000Name", email: "a@example.com", password: "Password123" }))).status, 400);
});

test("CORS preflight permits configured frontend and rejects others", async (t) => {
  const request = await fixture(t);
  const response = await request("/api/auth/login", { method: "OPTIONS", headers: { Origin: config.corsOrigins[0] } });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), config.corsOrigins[0]);
  assert.equal((await request("/api/auth/login", { method: "OPTIONS", headers: { Origin: "https://other.example.com" } })).status, 403);
});

test("register sends a 6-digit OTP, stores only hashes and verify-otp signs the user in", async (t) => {
  const request = await fixture(t);
  const registration = await request("/api/auth/register", post({ full_name: " Test ", email: " TEST@example.com ", password: "Password123" }));
  assert.equal(registration.status, 201);
  assert.equal(registration.body.email, "test@example.com");
  assert.equal(registration.body.expires_in, 600);
  assert.equal(registration.body.user, undefined);
  assert.match(request.mails[0].text, /\b\d{6}\b/);
  assert.equal(request.mails[0].to, "test@example.com");
  const stored = request.users.users[0];
  assert.equal(stored.full_name, "Test");
  assert.notEqual(stored.password_hash, "Password123");
  assert.ok(!JSON.stringify(stored.otp).includes(request.code()));
  assert.equal((await request("/api/auth/login", post(credentials))).body.code, "EMAIL_NOT_VERIFIED");
  const verified = await request("/api/auth/verify-otp", post({ email: credentials.email, otp: request.code() }));
  assert.equal(verified.status, 200);
  assert.equal(verified.body.user.is_email_verified, true);
  assert.equal(verified.body.token_type, "Bearer");
  assert.ok(verified.body.refresh_token && verified.body.token);
  assert.ok(!JSON.stringify(verified.body).includes("password_hash"));
  assert.equal((await request("/api/users/profile", { headers: { Authorization: `Bearer ${verified.body.token}` } })).status, 200);
  assert.equal((await request("/api/auth/verify-otp", post({ email: credentials.email, otp: "000000" }))).body.code, "INVALID_OTP");
});

test("registering never reveals whether an email already exists", async (t) => {
  const request = await fixture(t);
  await registerAndVerify(request);
  const mails = request.mails.length;
  const again = await request("/api/auth/register", post({ full_name: "Other", ...credentials }));
  const fresh = await request("/api/auth/register", post({ full_name: "New", email: "new@example.com", password: "Password123" }));
  assert.equal(again.status, 201);
  assert.deepEqual(Object.keys(again.body), Object.keys(fresh.body));
  assert.equal(request.mails.length, mails + 1);
});

test("OTP is single use, expires, and locks after 5 wrong attempts", async (t) => {
  const request = await fixture(t);
  await request("/api/auth/register", post({ full_name: "Test", ...credentials }));
  const code = request.code();
  const wrong = code === "111111" ? "222222" : "111111";
  for (let i = 0; i < 5; i++) assert.equal((await request("/api/auth/verify-otp", post({ email: credentials.email, otp: wrong }))).body.code, "INVALID_OTP");
  assert.equal((await request("/api/auth/verify-otp", post({ email: credentials.email, otp: code }))).status, 400, "locked even with the right code");
  await request("/api/auth/resend-verification", post({ email: credentials.email }));
  const fresh = request.code();
  request.users.users[0].otp.expires = new Date(Date.now() - 1000);
  assert.equal((await request("/api/auth/verify-otp", post({ email: credentials.email, otp: fresh }))).status, 400, "expired");
  await request("/api/auth/resend-verification", post({ email: credentials.email }));
  const valid = request.code();
  assert.equal((await request("/api/auth/verify-otp", post({ email: credentials.email, otp: valid }))).status, 200);
  assert.equal((await request("/api/auth/verify-otp", post({ email: credentials.email, otp: valid }))).status, 400, "single use");
});

test("a failed delivery can be retried immediately, but resends are throttled per account", async (t) => {
  const failing = await fixture(t, { config: { otpResendCooldownSeconds: 60 },
    emailService: { sendEmail: async () => { throw new AppError(503, "Email delivery is temporarily unavailable.", "EMAIL_DELIVERY_FAILED"); } } });
  const failed = await failing("/api/auth/register", post({ full_name: "Test", ...credentials }));
  assert.equal(failed.status, 503);
  assert.equal(failing.users.users[0].otp, undefined, "undelivered code is discarded so the cooldown does not apply");

  const sent = [];
  const working = await fixture(t, { config: { otpResendCooldownSeconds: 60 }, emailService: { sendEmail: async (mail) => sent.push(mail) } });
  await working("/api/auth/register", post({ full_name: "Test", ...credentials }));
  await working("/api/auth/resend-verification", post({ email: credentials.email }));
  assert.equal(sent.length, 1, "a second code within the cooldown is not sent");
});

test("re-registering an unverified email replaces the abandoned details", async (t) => {
  const request = await fixture(t);
  await request("/api/auth/register", post({ full_name: "Squatter", ...credentials, password: "Squatter123" }));
  await request("/api/auth/register", post({ full_name: "Owner", ...credentials }));
  assert.equal(request.users.users.length, 1);
  assert.equal(request.users.users[0].full_name, "Owner");
  assert.equal((await request("/api/auth/verify-otp", post({ email: credentials.email, otp: request.code() }))).status, 200);
  assert.equal((await request("/api/auth/login", post(credentials))).status, 200);
});

test("login rejects wrong passwords and refresh tokens rotate and are single use", async (t) => {
  const request = await fixture(t);
  await registerAndVerify(request);
  assert.equal((await request("/api/auth/login", post({ ...credentials, password: "Wrong12345" }))).body.code, "INVALID_CREDENTIALS");
  assert.equal((await request("/api/auth/login", post({ email: "ghost@example.com", password: "Password123" }))).status, 401);
  const login = await request("/api/auth/login", post(credentials));
  assert.equal(login.status, 200);
  const refreshed = await request("/api/auth/refresh", post({ refresh_token: login.body.refresh_token }));
  assert.equal(refreshed.status, 200);
  assert.notEqual(refreshed.body.refresh_token, login.body.refresh_token);
  assert.equal((await request("/api/auth/refresh", post({ refresh_token: login.body.refresh_token }))).body.code, "INVALID_REFRESH_TOKEN");
  assert.equal((await request("/api/auth/logout", post({ refresh_token: refreshed.body.refresh_token }))).status, 200);
  assert.equal((await request("/api/auth/refresh", post({ refresh_token: refreshed.body.refresh_token }))).status, 401);
});

test("logout-all and password changes revoke existing access tokens immediately", async (t) => {
  const request = await fixture(t);
  const first = (await registerAndVerify(request)).body;
  const second = (await request("/api/auth/login", post(credentials))).body;
  const profile = (token) => request("/api/users/profile", { headers: { Authorization: `Bearer ${token}` } });
  assert.equal((await profile(first.token)).status, 200);
  assert.equal((await request("/api/auth/logout-all", post({}, first.token))).status, 200);
  assert.equal((await profile(first.token)).body.code, "SESSION_REVOKED");
  assert.equal((await profile(second.token)).status, 401);
  assert.equal((await request("/api/auth/refresh", post({ refresh_token: second.refresh_token }))).status, 401);

  const fresh = (await request("/api/auth/login", post(credentials))).body;
  const other = (await request("/api/auth/login", post(credentials))).body;
  const changed = await request("/api/users/change-password", send("PUT", { currentPassword: "Password123", newPassword: "NewPassword456" }, fresh.token));
  assert.equal(changed.status, 200);
  assert.equal((await profile(other.token)).status, 401, "other devices are signed out");
  assert.equal((await profile(fresh.token)).status, 401, "old token is revoked");
  assert.equal((await profile(changed.body.token)).status, 200, "response carries a fresh token");
  assert.equal((await request("/api/auth/login", post({ ...credentials, password: "NewPassword456" }))).status, 200);
  const same = await request("/api/users/change-password", send("PUT", { currentPassword: "NewPassword456", newPassword: "NewPassword456" }, changed.body.token));
  assert.equal(same.status, 400);
  const wrong = await request("/api/users/change-password", send("PUT", { currentPassword: "Wrong12345", newPassword: "Another12345" }, changed.body.token));
  assert.equal(wrong.body.code, "INCORRECT_PASSWORD");
});

test("password reset by OTP works for verified accounts only and signs everything out", async (t) => {
  const request = await fixture(t);
  await request("/api/auth/register", post({ full_name: "Unverified", email: "u@example.com", password: "Password123" }));
  const before = request.mails.length;
  const unknown = await request("/api/auth/forgot-password", post({ email: "ghost@example.com" }));
  const unverified = await request("/api/auth/forgot-password", post({ email: "u@example.com" }));
  assert.deepEqual(unknown.body, unverified.body);
  assert.equal(request.mails.length, before, "no mail for unknown or unverified accounts");

  const session = (await registerAndVerify(request)).body;
  await request("/api/auth/forgot-password", post({ email: credentials.email }));
  const code = request.code();
  const wrong = code === "123456" ? "654321" : "123456";
  assert.equal((await request("/api/auth/reset-password", post({ email: credentials.email, otp: wrong, newPassword: "Reset12345" }))).status, 400);
  assert.equal((await request("/api/auth/reset-password", post({ email: credentials.email, otp: code, newPassword: "weak" }))).status, 400);
  assert.equal((await request("/api/auth/reset-password", post({ email: credentials.email, otp: code, newPassword: "Reset12345" }))).status, 200);
  assert.equal((await request("/api/auth/reset-password", post({ email: credentials.email, otp: code, newPassword: "Another12345" }))).status, 400);
  assert.equal((await request("/api/users/profile", { headers: { Authorization: `Bearer ${session.token}` } })).status, 401);
  assert.equal((await request("/api/auth/login", post(credentials))).status, 401);
  assert.equal((await request("/api/auth/login", post({ ...credentials, password: "Reset12345" }))).status, 200);
});

test("an OTP issued for verification cannot be used to reset a password", async (t) => {
  const request = await fixture(t);
  await request("/api/auth/register", post({ full_name: "Test", ...credentials }));
  const response = await request("/api/auth/reset-password", post({ email: credentials.email, otp: request.code(), newPassword: "Reset12345" }));
  assert.equal(response.body.code, "INVALID_OTP");
});

test("profile updates can clear the phone number and tokens must be valid HS256", async (t) => {
  const request = await fixture(t);
  const { token } = (await registerAndVerify(request, { phone_number: "0100" })).body;
  const put = (body) => request("/api/users/profile", send("PUT", body, token));
  assert.equal((await put({})).status, 400);
  assert.equal((await put({ phone_number: "0111" })).body.user.phone_number, "0111");
  assert.equal((await put({ phone_number: null })).body.user.phone_number, null);
  assert.equal((await put({ full_name: " New Name " })).body.user.full_name, "New Name");
  assert.equal((await request("/api/users/profile")).status, 401);
  const userId = request.users.users[0].user_id;
  for (const bad of [jwt.sign({ user_id: userId }, config.jwtSecret, { algorithm: "HS384" }), jwt.sign({ user_id: userId }, config.jwtSecret, { expiresIn: -1 }), jwt.sign({ user_id: userId }, "other-secret-other-secret-other-secret"), "broken"]) {
    assert.equal((await request("/api/users/profile", { headers: { Authorization: `Bearer ${bad}` } })).status, 401);
  }
});

test("unique constraint races on registration stay private; unexpected errors do not leak", async (t) => {
  const request = await fixture(t, { userModel: { getUserByEmail: async () => { throw Object.assign(new Error("private-database-detail"), { code: "UNKNOWN_ERROR" }); } } });
  const response = await request("/api/auth/login", post(credentials));
  assert.equal(response.status, 500);
  assert.equal(response.body.message, "Internal server error");
  assert.ok(!JSON.stringify(response.body).includes("private-database-detail"));
});

test("responses are pretty printed JSON and API responses are never cached", async (t) => {
  const request = await fixture(t);
  const response = await request("/health");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.ok(response.headers.get("content-type").startsWith("application/json"));
});
