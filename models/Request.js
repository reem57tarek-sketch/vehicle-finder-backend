const { ObjectId } = require("mongodb");

const REQUEST_STATUSES = ["pending", "approved", "rejected"];
const PAYMENT_STATUSES = ["pending", "paid", "failed"];

function serialize(request) {
  if (!request) return undefined;

  const {
    _id,
    user_id,
    vehicle_id,
    reviewed_by,
    ...fields
  } = request;

  return {
    request_id: _id.toString(),
    user_id: user_id.toString(),
    vehicle_id: vehicle_id.toString(),
    reviewed_by: reviewed_by ? reviewed_by.toString() : null,
    ...fields,
  };
}

function createRequestModel(database) {
  async function getCollection() {
    return database.requests();
  }

  return {
    async createRequest(data) {
      const now = new Date();

      const request = {
        user_id: new ObjectId(data.user_id),
        vehicle_id: new ObjectId(data.vehicle_id),
        proof_document: data.proof_document,
        payment_status: "pending",
        status: "pending",
        reviewed_by: null,
        created_at: now,
        updated_at: now,
      };

      const collection = await getCollection();
      const result = await collection.insertOne(request);

      return serialize({
        _id: result.insertedId,
        ...request,
      });
    },

    async getRequestById(id) {
      if (!ObjectId.isValid(id)) return undefined;

      const collection = await getCollection();
      const request = await collection.findOne({
        _id: new ObjectId(id),
      });

      return serialize(request);
    },

    async getRequestsByUser(userId) {
      if (!ObjectId.isValid(userId)) return [];

      const collection = await getCollection();
      const requests = await collection
        .find({ user_id: new ObjectId(userId) })
        .sort({ created_at: -1 })
        .toArray();

      return requests.map(serialize);
    },

    async getPendingRequests() {
      const collection = await getCollection();
      const requests = await collection
        .find({ status: "pending" })
        .sort({ created_at: 1 })
        .toArray();

      return requests.map(serialize);
    },

    async reviewRequest(requestId, adminId, status, session) {
      if (
        !ObjectId.isValid(requestId) ||
        !ObjectId.isValid(adminId) ||
        !["approved", "rejected"].includes(status)
      ) {
        return undefined;
      }

      const collection = await getCollection();
      const result = await collection.findOneAndUpdate(
        {
          _id: new ObjectId(requestId),
          status: "pending",
        },
        {
          $set: {
            status,
            reviewed_by: new ObjectId(adminId),
            updated_at: new Date(),
          },
        },
        {
          returnDocument: "after",
          ...(session ? { session } : {}),
        }
      );

      return serialize(result?.value ?? result);
    },
  };
}

module.exports = {
  createRequestModel,
  REQUEST_STATUSES,
  PAYMENT_STATUSES,
};