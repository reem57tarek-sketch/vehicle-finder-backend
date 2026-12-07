
const { ObjectId } = require("mongodb");

const VEHICLE_STATUSES = ["available", "claimed", "released"];

function serialize(vehicle) {
  if (!vehicle) return undefined;

  const {
    _id,
    report_id,
    reported_by,
    reserved_request_id,
    ...fields
  } = vehicle;

  return {
    vehicle_id: _id.toString(),
    report_id: report_id.toString(),
    reported_by: reported_by.toString(),
    reserved_request_id: reserved_request_id
      ? reserved_request_id.toString()
      : null,
    ...fields,
  };
}

function createVehicleModel(database) {
  async function getCollection() {
    return database.vehicles();
  }

  return {
    async createVehicle(data, session) {
      const now = new Date();

      const vehicle = {
        report_id: new ObjectId(data.report_id),
        reported_by: new ObjectId(data.reported_by),
        vehicle_image: data.vehicle_image,
        location: data.location,
        masked_plate: data.masked_plate,
        brand: data.brand,
        model: data.model,
        color: data.color,
        status: "available",
        reserved_request_id: null,
        created_at: now,
        updated_at: now,
      };

      const collection = await getCollection();

      const result = await collection.insertOne(
        vehicle,
        session ? { session } : {}
      );

      return serialize({
        _id: result.insertedId,
        ...vehicle,
      });
    },

    async getVehicleById(id) {
      if (!ObjectId.isValid(id)) return undefined;

      const collection = await getCollection();

      const vehicle = await collection.findOne({
        _id: new ObjectId(id),
      });

      return serialize(vehicle);
    },

    async getVehicleByReportId(reportId) {
      if (!ObjectId.isValid(reportId)) return undefined;

      const collection = await getCollection();

      const vehicle = await collection.findOne({
        report_id: new ObjectId(reportId),
      });

      return serialize(vehicle);
    },

    async reserveVehicle(vehicleId, requestId, session) {
      if (
        !ObjectId.isValid(vehicleId) ||
        !ObjectId.isValid(requestId)
      ) {
        return undefined;
      }

      const collection = await getCollection();

      const result = await collection.findOneAndUpdate(
        {
          _id: new ObjectId(vehicleId),
          status: "available",
          reserved_request_id: null,
        },
        {
          $set: {
            reserved_request_id: new ObjectId(requestId),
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
  createVehicleModel,
  VEHICLE_STATUSES,
};
