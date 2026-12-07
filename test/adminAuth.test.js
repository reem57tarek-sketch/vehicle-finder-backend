
const { test } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const adminAuthMiddleware = require("../middleware/adminAuthMiddleware");
const AppError = require("../utils/AppError");

const secret = "test-secret-with-more-than-32-bytes";
const adminId = "507f1f77bcf86cd799439011";

function createResponse() {
  return {};
}

function runMiddleware(middleware, authorization) {
  return new Promise((resolve) => {
    const req = {
      headers: authorization
        ? { authorization }
        : {},
    };

    const res = createResponse();

    middleware(req, res, (error) => {
      resolve({ req, res, error });
    });
  });
}

function createAdmin(overrides = {}) {
  return {
    admin_id: adminId,
    full_name: "Test Admin",
    email: "admin@example.com",
    is_active: true,
    ...overrides,
  };
}

function createToken(payload = { admin_id: adminId }) {
  return jwt.sign(payload, secret, {
    expiresIn: "1h",
    algorithm: "HS256",
  });
}

function createAdminModel(admin) {
  return {
    getAdminById: async () => admin,
  };
}

test("admin middleware accepts a valid active admin token", async () => {
  const token = createToken();
  const middleware = adminAuthMiddleware(
    secret,
    createAdminModel(createAdmin())
  );

  const { req, error } = await runMiddleware(
    middleware,
    `Bearer ${token}`
  );

  assert.equal(error, undefined);
  assert.deepEqual(req.admin, {
    admin_id: adminId,
    email: "admin@example.com",
    full_name: "Test Admin",
  });
});

test("admin middleware rejects a missing token", async () => {
  const middleware = adminAuthMiddleware(
    secret,
    createAdminModel(createAdmin())
  );

  const { error } = await runMiddleware(middleware);

  assert.ok(error instanceof AppError);
  assert.equal(error.status, 401);
  assert.equal(error.code, "ADMIN_AUTH_REQUIRED");
});

test("admin middleware rejects an invalid token", async () => {
  const middleware = adminAuthMiddleware(
    secret,
    createAdminModel(createAdmin())
  );

  const { error } = await runMiddleware(
    middleware,
    "Bearer invalid-token"
  );

  assert.equal(error.status, 401);
  assert.equal(error.code, "INVALID_ADMIN_TOKEN");
});

test("admin middleware rejects a user token", async () => {
  const token = createToken({
    user_id: "507f1f77bcf86cd799439012",
  });

  const middleware = adminAuthMiddleware(
    secret,
    createAdminModel(createAdmin())
  );

  const { error } = await runMiddleware(
    middleware,
    `Bearer ${token}`
  );

  assert.equal(error.status, 401);
  assert.equal(error.code, "INVALID_ADMIN_TOKEN");
});

test("admin middleware rejects an admin token with invalid admin ID", async () => {
  const token = createToken({ admin_id: "invalid-id" });

  const middleware = adminAuthMiddleware(
    secret,
    createAdminModel(createAdmin())
  );

  const { error } = await runMiddleware(
    middleware,
    `Bearer ${token}`
  );

  assert.equal(error.status, 401);
  assert.equal(error.code, "INVALID_ADMIN_TOKEN");
});

test("admin middleware rejects an admin that does not exist", async () => {
  const token = createToken();

  const middleware = adminAuthMiddleware(
    secret,
    createAdminModel(null)
  );

  const { error } = await runMiddleware(
    middleware,
    `Bearer ${token}`
  );

  assert.equal(error.status, 403);
  assert.equal(error.code, "ADMIN_ACCESS_DENIED");
});

test("admin middleware rejects an inactive admin", async () => {
  const token = createToken();

  const middleware = adminAuthMiddleware(
    secret,
    createAdminModel(createAdmin({ is_active: false }))
  );

  const { error } = await runMiddleware(
    middleware,
    `Bearer ${token}`
  );

  assert.equal(error.status, 403);
  assert.equal(error.code, "ADMIN_ACCESS_DENIED");
});

test("admin middleware rejects database errors", async () => {
  const token = createToken();

  const Admin = {
    getAdminById: async () => {
      throw new Error("Database connection failed");
    },
  };

  const middleware = adminAuthMiddleware(secret, Admin);

  const { error } = await runMiddleware(
    middleware,
    `Bearer ${token}`
  );

  assert.equal(error.status, 401);
  assert.equal(error.code, "INVALID_ADMIN_TOKEN");
});

test("admin middleware rejects a token signed with another secret", async () => {
  const token = jwt.sign(
    { admin_id: adminId },
    "another-secret-with-more-than-32-bytes",
    { algorithm: "HS256" }
  );

  const middleware = adminAuthMiddleware(
    secret,
    createAdminModel(createAdmin())
  );

  const { error } = await runMiddleware(
    middleware,
    `Bearer ${token}`
  );

  assert.equal(error.status, 401);
  assert.equal(error.code, "INVALID_ADMIN_TOKEN");
});
