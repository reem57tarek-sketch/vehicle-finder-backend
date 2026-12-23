const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../app");

test("auth endpoints are rate limited per account and security headers are set", async (t) => {
  const config = { jwtSecret: "s".repeat(40), baseUrl: "http://localhost", corsOrigins: [], docsEnabled: true, trustProxy: 1, bcryptCost: 10 };
  const app = createApp({ config, database: { check: async () => {} }, emailService: { sendEmail: async () => {} },
    userModel: { getUserByEmail: async () => undefined } });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  const login = (email) => fetch(`${url}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: "Passw0rd!" }) });
  const codes = [];
  for (let i = 0; i < 12; i++) codes.push((await login("a@example.com")).status);
  assert.deepEqual(codes.slice(0, 10), Array(10).fill(401));
  assert.deepEqual(codes.slice(10), [429, 429]);
  assert.equal((await login("b@example.com")).status, 401);
  const health = await fetch(`${url}/health`);
  assert.ok(health.headers.get("strict-transport-security"));
});

test("documentation can be disabled", async (t) => {
  const config = { jwtSecret: "s".repeat(40), baseUrl: "http://localhost", corsOrigins: [], docsEnabled: false, trustProxy: 1 };
  const app = createApp({ config, database: { check: async () => {} }, emailService: { sendEmail: async () => {} }, userModel: {} });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => server.close());
  assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/api-docs/`)).status, 404);
});
