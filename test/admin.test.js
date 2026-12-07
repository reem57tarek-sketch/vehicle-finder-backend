
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { ObjectId } = require("mongodb");
const { createAdminModel } = require("../models/Admin");

function createFakeAdminsCollection() {
  const documents = [];

  return {
    async insertOne(document) {
      const _id = new ObjectId();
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
        (item) => item._id.equals(filter._id) && item.is_active === true
      );

      if (!document) return null;

      Object.assign(document, update.$set);

      const result = { ...document };

      if (options.projection) {
        for (const field of Object.keys(result)) {
          if (!options.projection[field]) delete result[field];
        }
      }

      return result;
    },
  };
}

function setup() {
  const admins = createFakeAdminsCollection();

  const database = {
    admins: async () => admins,
  };

  return {
    model: createAdminModel(database),
  };
}

const adminData = {
  full_name: "Admin User",
  email: "ADMIN@example.com",
  password_hash: "hashed-password",
};

test("createAdmin stores an admin and returns public fields only", async () => {
  const { model } = setup();

  const admin = await model.createAdmin(adminData);

  assert.match(admin.admin_id, /^[a-f0-9]{24}$/);
  assert.equal(admin.full_name, "Admin User");
  assert.equal(admin.email, "admin@example.com");
  assert.equal(admin.is_active, true);
  assert.equal(admin.last_login_at, undefined);
  assert.equal(admin.password_hash, undefined);
});

test("getAdminByEmail finds email without case sensitivity", async () => {
  const { model } = setup();

  await model.createAdmin(adminData);

  const admin = await model.getAdminByEmail("Admin@Example.com");

  assert.ok(admin);
  assert.equal(admin.email, "admin@example.com");
  assert.equal(admin.password_hash, undefined);
});

test("getAdminForLogin includes password hash", async () => {
  const { model } = setup();

  await model.createAdmin(adminData);

  const admin = await model.getAdminForLogin("admin@example.com");

  assert.equal(admin.password_hash, "hashed-password");
  assert.equal(admin.is_active, true);
});

test("getAdminById returns undefined for invalid ID", async () => {
  const { model } = setup();

  assert.equal(await model.getAdminById("invalid-id"), undefined);
});

test("getAdminById returns public admin data", async () => {
  const { model } = setup();

  const created = await model.createAdmin(adminData);
  const admin = await model.getAdminById(created.admin_id);

  assert.equal(admin.admin_id, created.admin_id);
  assert.equal(admin.email, "admin@example.com");
  assert.equal(admin.password_hash, undefined);
});

test("updateLastLogin updates active admin", async () => {
  const { model } = setup();

  const created = await model.createAdmin(adminData);
  const updated = await model.updateLastLogin(created.admin_id);

  assert.ok(updated);
  assert.equal(updated.admin_id, created.admin_id);
  assert.ok(updated.updated_at instanceof Date);
  assert.equal(updated.password_hash, undefined);
});

test("updateLastLogin rejects invalid IDs", async () => {
  const { model } = setup();

  assert.equal(await model.updateLastLogin("invalid-id"), undefined);
});

test("getAdminByEmail rejects non-string values", async () => {
  const { model } = setup();

  assert.equal(await model.getAdminByEmail(null), undefined);
});

test("getAdminForLogin rejects non-string values", async () => {
  const { model } = setup();

  assert.equal(await model.getAdminForLogin(null), undefined);
});
