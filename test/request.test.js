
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

function createFakeCollection() {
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
          return documents.filter((document) =>
            Object.entries(filter).every(([key, value]) =>
              document[key]?.equals
                ? document[key].equals(value)
                : document[key] === value
            )
          );
        },
      };
    },
  };
}

async function setup(t) {
  const requests = createFakeCollection();
  const vehicles = createFakeCollection();

  const database = {
    requests: async () => requests,
    vehicles: async () => vehicles,
    reports: async () => createFakeCollection(),
    admins: async () => createFakeCollection(),
    users: async () => createFakeCollection(),
    check: async () => {},
  };

  const app = createApp({
    config,
    database,
    emailService: {
      sendEmail: async () => ({ id: "test" }),
    },
  });

  const server = app.listen(0, "127.0.0.1");

  await new Promise((resolve) =>
    server.once("listening", resolve)
  );

  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));

  const userId = new ObjectId().toString();
  const otherUserId = new ObjectId().toString();
  const vehicleId = new ObjectId();

  await vehicles.insertOne({
    _id: vehicleId,
    report_id: new ObjectId(),
    reported_by: new ObjectId(),
    vehicle_image: "https://example.com/car.jpg",
    location: "Cairo",
    masked_plate: "ABC***",
    brand: "Toyota",
    model: "Corolla",
    color: "White",
    status: "available",
    created_at: new Date(),
    updated_at: new Date(),
  });

  const token = jwt.sign(
    { user_id: userId, email: "test@example.com" },
    config.jwtSecret,
    { expiresIn: "1h", algorithm: "HS256" }
  );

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
    token,
    otherToken,
    vehicleId: vehicleId.toString(),
  };
}

test("requests routes require authentication", async (t) => {
  const { request } = await setup(t);

  const response = await request("/api/requests/my-requests");

  assert.equal(response.status, 401);
  assert.equal(response.body.code, "AUTH_REQUIRED");
});

test("authenticated user can create an ownership request", async (t) => {
  const { request, token, vehicleId } = await setup(t);

  const response = await request("/api/requests", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      vehicle_id: vehicleId,
      proof_document: "https://example.com/proof.pdf",
    }),
  });

  assert.equal(response.status, 201);
  assert.equal(response.body.request.status, "pending");
  assert.equal(response.body.request.payment_status, "pending");
});

test("creating a request with missing fields returns 400", async (t) => {
  const { request, token } = await setup(t);

  const response = await request("/api/requests", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({}),
  });

  assert.equal(response.status, 400);
});

test("creating a request with invalid vehicle ID returns 400", async (t) => {
  const { request, token } = await setup(t);

  const response = await request("/api/requests", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      vehicle_id: "invalid-id",
      proof_document: "proof.pdf",
    }),
  });

  assert.equal(response.status, 400);
});

test("creating a request for an unavailable vehicle returns 404", async (t) => {
  const { request, token } = await setup(t);

  const response = await request("/api/requests", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      vehicle_id: new ObjectId().toString(),
      proof_document: "proof.pdf",
    }),
  });

  assert.equal(response.status, 404);
});

test("user can retrieve their own requests", async (t) => {
  const { request, token, vehicleId } = await setup(t);

  const created = await request("/api/requests", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      vehicle_id: vehicleId,
      proof_document: "proof.pdf",
    }),
  });

  assert.equal(created.status, 201);

  const response = await request("/api/requests/my-requests", {
    headers: { Authorization: `Bearer ${token}` },
  });

  assert.equal(response.status, 200);
  assert.equal(response.body.count, 1);
});

test("user cannot retrieve another user's request", async (t) => {
  const { request, token, otherToken, vehicleId } = await setup(t);

  const created = await request("/api/requests", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      vehicle_id: vehicleId,
      proof_document: "proof.pdf",
    }),
  });

  const requestId = created.body.request.request_id;

  const response = await request(`/api/requests/${requestId}`, {
    headers: { Authorization: `Bearer ${otherToken}` },
  });

  assert.equal(response.status, 403);
});

test("invalid request ID returns 400", async (t) => {
  const { request, token } = await setup(t);

  const response = await request("/api/requests/invalid-id", {
    headers: { Authorization: `Bearer ${token}` },
  });

  assert.equal(response.status, 400);
});

test("nonexistent request returns 404", async (t) => {
  const { request, token } = await setup(t);

  const response = await request(
    `/api/requests/${new ObjectId()}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  assert.equal(response.status, 404);
});
