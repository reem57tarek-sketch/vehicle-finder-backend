
const { test } = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { ObjectId } = require("mongodb");
const { createApp } = require("../app");

const config = {
  jwtSecret: "test-secret-with-more-than-32-bytes",
  baseUrl: "https://api.example.com",
  resetUrl: "https://app.example.com/reset-password",
  corsOrigins: [],
};

function createFakeAdminsCollection() {
  const documents = [];

  return {
    async insertOne(document) {
      const _id = document._id || new ObjectId();
      documents.push({ _id, ...document });
      return { insertedId: _id };
    },

    async findOne(filter, options = {}) {
      let document = documents.find((item) => {
        if (filter._id) return item._id.equals(filter._id);

        if (filter.email) {
          return item.email.toLowerCase() === filter.email.toLowerCase();
        }

        return false;
      });

      if (!document) return null;

      if (options.projection) {
        const selected = {};

        for (const [field, included] of Object.entries(options.projection)) {
          if (included && document[field] !== undefined) {
            selected[field] = document[field];
          }
        }

        document = selected;
      }

      return { ...document };
    },

    async findOneAndUpdate(filter, update, options = {}) {
      const document = documents.find(
        (item) =>
          item._id.equals(filter._id) &&
          item.is_active === true
      );

      if (!document) return null;

      Object.assign(document, update.$set);

      const result = { ...document };

      if (options.projection) {
        for (const field of Object.keys(result)) {
          if (!options.projection[field]) {
            delete result[field];
          }
        }
      }

      return result;
    },
  };
}

function createFakeReportsCollection() {
  const documents = [];

  return {
    async insertOne(document) {
      const _id = document._id || new ObjectId();

      documents.push({ ...document, _id });

      return { insertedId: _id };
    },

    find(filter) {
      return {
        sort() {
          return {
            async toArray() {
              return documents
                .filter((item) => item.status === filter.status)
                .map((item) => ({ ...item }));
            },
          };
        },
      };
    },

    async findOne(filter) {
      const document = documents.find(
        (item) => item._id.equals(filter._id)
      );

      return document ? { ...document } : null;
    },

    async findOneAndUpdate(filter, update) {
      const document = documents.find(
        (item) =>
          item._id.equals(filter._id) &&
          item.status === filter.status
      );

      if (!document) return null;

      Object.assign(document, update.$set);

      return { ...document };
    },
  };
}


function createFakeVehiclesCollection() {
  const documents = [];

  return {
    async insertOne(document) {
      const _id = document._id || new ObjectId();

      documents.push({ ...document, _id });

      return { insertedId: _id };
    },

    async findOne(filter) {
      const document = documents.find((item) => {
        if (filter._id) return item._id.equals(filter._id);

        if (filter.report_id) {
          return item.report_id.equals(filter.report_id);
        }

        return false;
      });

      return document ? { ...document } : null;
    },

    async findOneAndUpdate(filter, update) {
      const document = documents.find((item) => {
        if (!item._id.equals(filter._id)) return false;

        if (filter.status && item.status !== filter.status) {
          return false;
        }

        if (
          Object.hasOwn(filter, "reserved_request_id") &&
          item.reserved_request_id !== filter.reserved_request_id
        ) {
          return false;
        }

        return true;
      });

      if (!document) return null;

      Object.assign(document, update.$set);

      return { ...document };
    },

    async countDocuments() {
      return documents.length;
    },
  };
}

function createFakeRequestsCollection() {
  const documents = [];

  return {
    async insertOne(document) {
      const _id = document._id || new ObjectId();

      documents.push({ ...document, _id });

      return { insertedId: _id };
    },

    find(filter) {
      return {
        sort() {
          return {
            async toArray() {
              return documents
                .filter((item) => item.status === filter.status)
                .map((item) => ({ ...item }));
            },
          };
        },
      };
    },

    async findOne(filter) {
      const document = documents.find(
        (item) => item._id.equals(filter._id)
      );

      return document ? { ...document } : null;
    },

    async findOneAndUpdate(filter, update) {
      const document = documents.find(
        (item) =>
          item._id.equals(filter._id) &&
          item.status === filter.status
      );

      if (!document) return null;

      Object.assign(document, update.$set);

      return { ...document };
    },
  };
}

async function setup(t, options = {}) {
  const admins = createFakeAdminsCollection();
  const reports = createFakeReportsCollection();
  const vehicles = createFakeVehiclesCollection();
  const requests = createFakeRequestsCollection();

  const password = "AdminPassword123";
  const passwordHash = await bcrypt.hash(password, 4);

  const adminId = new ObjectId();
  const reportId = new ObjectId();
  const userId = new ObjectId();
  const vehicleId = new ObjectId();
  const requestId = new ObjectId();

  await admins.insertOne({
    _id: adminId,
    full_name: "Admin User",
    email: "admin@example.com",
    password_hash: passwordHash,
    is_active: options.isActive !== false,
    last_login_at: null,
    created_at: new Date(),
    updated_at: new Date(),
  });

  await reports.insertOne({
    _id: reportId,
    user_id: userId,
    report_type: options.reportType || "found",
    vehicle_image: "https://example.com/vehicle.jpg",
    location: "Cairo",
    masked_plate: "ABC-***",
    brand: "Toyota",
    model: "Corolla",
    color: "White",
    status: "pending",
    reviewed_by: null,
    created_at: new Date(),
    updated_at: new Date(),
  });


if (options.withRequestData) {

   await vehicles.insertOne({
  _id: vehicleId,
  report_id: new ObjectId(),
  reported_by: userId,
  vehicle_image: "https://example.com/vehicle.jpg",
  location: "Cairo",
  masked_plate: "ABC-***",
  brand: "Toyota",
  model: "Corolla",
  color: "White",
  status: "available",
  reserved_request_id: null,
  created_at: new Date(),
  updated_at: new Date(),
});

await requests.insertOne({
  _id: requestId,
  user_id: userId,
  vehicle_id: vehicleId,
  proof_document: "https://example.com/proof.pdf",
  payment_status: "pending",
  status: "pending",
  reviewed_by: null,
  created_at: new Date(),
  updated_at: new Date(),
});
}
  const database = {
    admins: async () => admins,
    reports: async () => reports,
    vehicles: async () => vehicles,
    requests: async () => requests,
    check: async () => {},

    withTransaction: async (callback) => {
      return callback({});
    },
  };

  const app = createApp({
    config,
    database,
    emailService: {
      sendEmail: async () => ({ id: "test" }),
    },
  });

  const server = app.listen(0, "127.0.0.1");

  await new Promise((resolve) => server.once("listening", resolve));

  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));

  async function request(path, requestOptions = {}) {
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}${path}`,
      {
        ...requestOptions,
        headers: {
          "Content-Type": "application/json",
          ...requestOptions.headers,
        },
      }
    );

    return {
      status: response.status,
      body: await response.json(),
    };
  }

  const adminToken = jwt.sign(
    {
      admin_id: adminId.toString(),
      email: "admin@example.com",
    },
    config.jwtSecret,
    {
      expiresIn: "1h",
      algorithm: "HS256",
    }
  );

  return {
  request,
  password,
  adminId: adminId.toString(),
  reportId: reportId.toString(),
  adminToken,
  vehicles,
  requests,
  userId: userId.toString(),
  vehicleId: vehicleId.toString(),
  requestId: requestId.toString(),
};
}


// Admin Login Tests

test("admin can log in with valid credentials", async (t) => {
  const { request, password, adminId } = await setup(t);

  const response = await request("/api/admin/login", {
    method: "POST",
    body: JSON.stringify({
      email: "admin@example.com",
      password,
    }),
  });

  assert.equal(response.status, 200);
  assert.equal(response.body.message, "Admin login successful");
  assert.ok(response.body.token);

  const decoded = jwt.verify(response.body.token, config.jwtSecret, {
    algorithms: ["HS256"],
  });

  assert.equal(decoded.admin_id, adminId);
  assert.equal(response.body.admin.admin_id, adminId);
  assert.equal(response.body.admin.email, "admin@example.com");
  assert.equal(response.body.admin.password_hash, undefined);
});

test("admin login accepts uppercase email", async (t) => {
  const { request, password } = await setup(t);

  const response = await request("/api/admin/login", {
    method: "POST",
    body: JSON.stringify({
      email: "ADMIN@EXAMPLE.COM",
      password,
    }),
  });

  assert.equal(response.status, 200);
});

test("admin login rejects unknown email", async (t) => {
  const { request, password } = await setup(t);

  const response = await request("/api/admin/login", {
    method: "POST",
    body: JSON.stringify({
      email: "unknown@example.com",
      password,
    }),
  });

  assert.equal(response.status, 401);
});

test("admin login rejects incorrect password", async (t) => {
  const { request } = await setup(t);

  const response = await request("/api/admin/login", {
    method: "POST",
    body: JSON.stringify({
      email: "admin@example.com",
      password: "WrongPassword123",
    }),
  });

  assert.equal(response.status, 401);
});

test("inactive admin cannot log in", async (t) => {
  const { request, password } = await setup(t, {
    isActive: false,
  });

  const response = await request("/api/admin/login", {
    method: "POST",
    body: JSON.stringify({
      email: "admin@example.com",
      password,
    }),
  });

  assert.equal(response.status, 403);
});

test("admin login rejects missing email", async (t) => {
  const { request, password } = await setup(t);

  const response = await request("/api/admin/login", {
    method: "POST",
    body: JSON.stringify({ password }),
  });

  assert.equal(response.status, 400);
  assert.equal(response.body.code, "VALIDATION_ERROR");
});

test("admin login rejects invalid email", async (t) => {
  const { request, password } = await setup(t);

  const response = await request("/api/admin/login", {
    method: "POST",
    body: JSON.stringify({
      email: "invalid-email",
      password,
    }),
  });

  assert.equal(response.status, 400);
});

test("admin login rejects missing password", async (t) => {
  const { request } = await setup(t);

  const response = await request("/api/admin/login", {
    method: "POST",
    body: JSON.stringify({
      email: "admin@example.com",
    }),
  });

  assert.equal(response.status, 400);
});

test("admin login rejects password shorter than 8 characters", async (t) => {
  const { request } = await setup(t);

  const response = await request("/api/admin/login", {
    method: "POST",
    body: JSON.stringify({
      email: "admin@example.com",
      password: "1234567",
    }),
  });

  assert.equal(response.status, 400);
});

test("admin login rejects password longer than 72 bytes", async (t) => {
  const { request } = await setup(t);

  const response = await request("/api/admin/login", {
    method: "POST",
    body: JSON.stringify({
      email: "admin@example.com",
      password: "a".repeat(73),
    }),
  });

  assert.equal(response.status, 400);
});

// Admin Pending Reports Tests

test("admin can get pending reports", async (t) => {
  const { request, adminToken, reportId } = await setup(t);

  const response = await request("/api/admin/reports/pending", {
    headers: {
      Authorization: `Bearer ${adminToken}`,
    },
  });

  assert.equal(response.status, 200);
  assert.equal(response.body.message, "Pending reports retrieved successfully");
  assert.equal(response.body.count, 1);
  assert.equal(response.body.reports[0].report_id, reportId);
  assert.equal(response.body.reports[0].status, "pending");
});

test("pending reports endpoint requires admin token", async (t) => {
  const { request } = await setup(t);

  const response = await request("/api/admin/reports/pending");

  assert.equal(response.status, 401);
  assert.equal(response.body.code, "ADMIN_AUTH_REQUIRED");
});


// Admin Approve Report Tests

test("admin can approve a pending found report and create a vehicle", async (t) => {
  const { request, adminToken, reportId, adminId, vehicles, userId } =
    await setup(t);

  const response = await request(
    `/api/admin/reports/${reportId}/approve`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${adminToken}`,
      },
    }
  );

  assert.equal(response.status, 200);
  assert.equal(response.body.message, "Report approved successfully");
  assert.equal(response.body.report.status, "approved");
  assert.equal(response.body.report.report_id, reportId);
  assert.equal(response.body.report.reviewed_by.toString(), adminId);

  assert.equal(await vehicles.countDocuments(), 1);

  const vehicle = await vehicles.findOne({
    report_id: new ObjectId(reportId),
  });

  assert.ok(vehicle);
  assert.equal(vehicle.reported_by.toString(), userId);
  assert.equal(vehicle.status, "available");
  assert.equal(vehicle.brand, "Toyota");
  assert.equal(vehicle.model, "Corolla");
  assert.equal(vehicle.color, "White");
  assert.equal(vehicle.masked_plate, "ABC-***");
});

test("admin can approve a pending lost report without creating a vehicle", async (t) => {
  const { request, adminToken, reportId, vehicles } = await setup(t, {
    reportType: "lost",
  });

  const response = await request(
    `/api/admin/reports/${reportId}/approve`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${adminToken}`,
      },
    }
  );

  assert.equal(response.status, 200);
  assert.equal(response.body.report.report_type, "lost");
  assert.equal(response.body.report.status, "approved");
  assert.equal(await vehicles.countDocuments(), 0);
});

test("approving a report requires admin token", async (t) => {
  const { request, reportId } = await setup(t);

  const response = await request(
    `/api/admin/reports/${reportId}/approve`,
    {
      method: "PATCH",
    }
  );

  assert.equal(response.status, 401);
  assert.equal(response.body.code, "ADMIN_AUTH_REQUIRED");
});


// Admin Reject Report Tests

test("admin can reject a pending report without creating a vehicle", async (t) => {
  const { request, adminToken, reportId, adminId, vehicles } = await setup(t, {
    reportType: "found",
  });

  const response = await request(
    `/api/admin/reports/${reportId}/reject`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${adminToken}`,
      },
    }
  );

  assert.equal(response.status, 200);
  assert.equal(response.body.message, "Report rejected successfully");
  assert.equal(response.body.report.status, "rejected");
  assert.equal(response.body.report.report_id, reportId);
  assert.equal(response.body.report.reviewed_by.toString(), adminId);
  assert.equal(await vehicles.countDocuments(), 0);
});

test("rejecting a report requires admin token", async (t) => {
  const { request, reportId } = await setup(t);

  const response = await request(
    `/api/admin/reports/${reportId}/reject`,
    {
      method: "PATCH",
    }
  );

  assert.equal(response.status, 401);
  assert.equal(response.body.code, "ADMIN_AUTH_REQUIRED");
});


// Admin Report Validation Tests

test("admin cannot review an already approved report", async (t) => {
  const { request, adminToken, reportId } = await setup(t);

  const firstResponse = await request(
    `/api/admin/reports/${reportId}/approve`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${adminToken}`,
      },
    }
  );

  assert.equal(firstResponse.status, 200);

  const secondResponse = await request(
    `/api/admin/reports/${reportId}/reject`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${adminToken}`,
      },
    }
  );

  assert.equal(secondResponse.status, 409);
  assert.equal(secondResponse.body.code, "REPORT_ALREADY_REVIEWED");
});

test("admin cannot review a nonexistent report", async (t) => {
  const { request, adminToken } = await setup(t);
  const missingReportId = new ObjectId().toString();

  const response = await request(
    `/api/admin/reports/${missingReportId}/approve`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${adminToken}`,
      },
    }
  );

  assert.equal(response.status, 404);
  assert.equal(response.body.code, "REPORT_NOT_FOUND");
});

test("admin cannot review a report with invalid ID", async (t) => {
  const { request, adminToken } = await setup(t);

  const response = await request(
    "/api/admin/reports/invalid-id/approve",
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${adminToken}`,
      },
    }
  );

  assert.equal(response.status, 400);
  assert.equal(response.body.code, "VALIDATION_ERROR");
});


test("admin can approve an ownership request and reserve its vehicle without claiming it", async (t) => {
  const {
    request,
    adminToken,
    requestId,
    vehicleId,
    vehicles,
  } = await setup(t, { withRequestData: true });

  const response = await request(
    `/api/admin/requests/${requestId}/approve`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${adminToken}`,
      },
    }
  );

  assert.equal(response.status, 200);
  assert.equal(response.body.request.status, "approved");
  assert.equal(response.body.request.payment_status, "pending");

  const vehicle = await vehicles.findOne({
    _id: new ObjectId(vehicleId),
  });

  assert.ok(vehicle);
  assert.equal(vehicle.status, "available");
  assert.equal(
    vehicle.reserved_request_id.toString(),
    requestId
  );
});
