
const { ObjectId } = require("mongodb");

const publicFields = {
  _id: 1,
  full_name: 1,
  email: 1,
  is_active: 1,
  created_at: 1,
  updated_at: 1,
};

const emailOptions = {
  collation: { locale: "en", strength: 2 },
};

function serialize(document) {
  if (!document) return undefined;

  const { _id, ...fields } = document;

  return {
    admin_id: _id.toString(),
    ...fields,
  };
}

function idFilter(id) {
  return typeof id === "string" && /^[a-f0-9]{24}$/i.test(id)
    ? { _id: new ObjectId(id) }
    : null;
}

function createAdminModel(database) {
  async function findId(id, projection) {
    const filter = idFilter(id);

    if (!filter) return undefined;

    return serialize(
      await (await database.admins()).findOne(filter, { projection })
    );
  }

  return {
    getAdminById: (id) => findId(id, publicFields),

    async getAdminByEmail(email) {
      if (typeof email !== "string") return undefined;

      return serialize(
        await (await database.admins()).findOne(
          {
            email: email.trim().toLowerCase(),
          },
          {
            ...emailOptions,
           projection: publicFields,
          }
        )
      );
    },

    async getAdminForLogin(email) {
      if (typeof email !== "string") return undefined;

      return serialize(
        await (await database.admins()).findOne(
          { email: email.trim().toLowerCase() },
          {
            ...emailOptions,
            projection: {
              _id: 1,
              full_name: 1,
              email: 1,
              password_hash: 1,
              is_active: 1,
            },
          }
        )
      );
    },

    async createAdmin(data) {
      const now = new Date();

      const document = {
        full_name: data.full_name.trim(),
        email: data.email.trim().toLowerCase(),
        password_hash: data.password_hash,
        is_active: true,
        last_login_at: null,
        created_at: now,
        updated_at: now,
      };

      const { insertedId } = await (
        await database.admins()
      ).insertOne(document);

      return findId(insertedId.toString(), publicFields);
    },

    async updateLastLogin(id) {
      const filter = idFilter(id);

      if (!filter) return undefined;

      return serialize(
        await (await database.admins()).findOneAndUpdate(
          { ...filter, is_active: true },
          {
            $set: {
              last_login_at: new Date(),
              updated_at: new Date(),
            },
          },
          {
            returnDocument: "after",
            includeResultMetadata: false,
            projection: publicFields,
          }
        )
      );
    },
  };
}

module.exports = { createAdminModel };
