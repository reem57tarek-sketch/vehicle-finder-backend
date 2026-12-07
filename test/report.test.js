
const { test } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const { ObjectId } = require("mongodb");
const { createApp } = require("../app");

const config = {
  jwtSecret: "test-secret-with-more-than-32-bytes",
  baseUrl: "https://api.example.com",
  resetUrl: "https://app.example.com/reset-password",
  corsOrigins: [],
};

function createFakeReportsCollection() {
  const documents = [];

  return {
    async insertOne(document) {
      const _id = new ObjectId();
      documents.push({ _id, ...document });
      return { insertedId: _id };
    },

    async findOne(filter) {
      return documents.find((document) =>
        document._id.equals(filter._id)
      ) || null;
    },

    find(filter) {
      return {
        sort() {
          return this;
        },
        async toArray() {
          return documents
            .filter((document) => document.user_id.equals(filter.user_id))
            .sort((a, b) => b.created_at - a.created_at);
        },
      };
    },
  };
}

async function setup(t) {
  const reports = createFakeReportsCollection();

  const database = {
    reports: async () => reports,
    check: async () => {},
  };

  const app = createApp({
    config,
    database,
    emailService: { sendEmail: async () => ({ id: "test" }) },
  });

  const server = app.listen(0, "127.0.0.1");

  await new Promise((resolve) => server.once("listening", resolve));

  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));

  const userId = new ObjectId().toString();

  const token = jwt.sign(
    { user_id: userId, email: "test@example.com" },
    config.jwtSecret,
    { expiresIn: "1h", algorithm: "HS256" }
  );

  const otherUserId = new ObjectId().toString();

  const otherToken = jwt.sign(
    { user_id: otherUserId, email: "other@example.com" },
    config.jwtSecret,
    { expiresIn: "1h", algorithm: "HS256" }
  );

  async function request(path, options = {}) {
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}${path}`,
      {
        ...options,
        headers: {
          "Content-Type": "application/json",
          ...options.headers,
        },
      }
    );

    return {
      status: response.status,
      body: await response.json(),
    };
  }

  return {
    request,
    userId,
    token,
    otherToken,
  };
}

const reportData = {
  report_type: "found",
  vehicle_image: "https://example.com/car.jpg",
  location: "Cairo",
  masked_plate: "ABC***",
  brand: "Toyota",
  model: "Corolla",
  color: "White",
};

test("reports routes require authentication", async (t) => {
  const { request } = await setup(t);

  const response = await request("/api/reports/my-reports");

  assert.equal(response.status, 401);
  assert.equal(response.body.code, "AUTH_REQUIRED");
});

test("authenticated user can create a report", async (t) => {
  const { request, token, userId } = await setup(t);

  const response = await request("/api/reports", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(reportData),
  });

  assert.equal(response.status, 201);
  assert.equal(response.body.report.user_id.toString(), userId);
  assert.equal(response.body.report.status, "pending");
});

test("user can retrieve only their own reports", async (t) => {
  const { request, token, otherToken } = await setup(t);

  const created = await request("/api/reports", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(reportData),
  });

  assert.equal(created.status, 201);

  const ownReports = await request("/api/reports/my-reports", {
    headers: { Authorization: `Bearer ${token}` },
  });

  assert.equal(ownReports.status, 200);
  assert.equal(ownReports.body.count, 1);

  const otherReports = await request("/api/reports/my-reports", {
    headers: { Authorization: `Bearer ${otherToken}` },
  });

  assert.equal(otherReports.status, 200);
  assert.equal(otherReports.body.count, 0);
});

test("user cannot retrieve another user's report", async (t) => {
  const { request, token, otherToken } = await setup(t);

  const created = await request("/api/reports", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(reportData),
  });

  const reportId = created.body.report.report_id;

  const response = await request(`/api/reports/${reportId}`, {
    headers: { Authorization: `Bearer ${otherToken}` },
  });

  assert.equal(response.status, 403);
});

test("invalid report ID returns 404", async (t) => {
  const { request, token } = await setup(t);

  const response = await request("/api/reports/invalid-id", {
    headers: { Authorization: `Bearer ${token}` },
  });

  assert.equal(response.status, 404);
});
