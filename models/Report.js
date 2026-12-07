
const { ObjectId } = require("mongodb");

const REPORT_TYPES = ["lost", "found"];
const REPORT_STATUSES = ["pending", "approved", "rejected"];

function serialize(report) {
  if (!report) return undefined;

  const { _id, ...fields } = report;

  return {
    report_id: _id.toString(),
    ...fields,
  };
}

function createReportModel(database) {
  async function getCollection() {
    return database.reports();
  }

  return {
    async createReport(data) {
      const now = new Date();

      const report = {
        user_id: new ObjectId(data.user_id),
        report_type: data.report_type,
        vehicle_image: data.vehicle_image,
        location: data.location,
        masked_plate: data.masked_plate,
        brand: data.brand,
        model: data.model,
        color: data.color,
        status: "pending",
        reviewed_by: null,
        created_at: now,
        updated_at: now,
      };

      const collection = await getCollection();
      const result = await collection.insertOne(report);

      return serialize({
        _id: result.insertedId,
        ...report,
      });
    },

    async getReportById(id) {
      if (!ObjectId.isValid(id)) return undefined;

      const collection = await getCollection();

      const report = await collection.findOne({
        _id: new ObjectId(id),
      });

      return serialize(report);
    },

    async getReportsByUser(userId) {
      if (!ObjectId.isValid(userId)) return [];

      const collection = await getCollection();

      const reports = await collection
        .find({ user_id: new ObjectId(userId) })
        .sort({ created_at: -1 })
        .toArray();

      return reports.map(serialize);
    },

    async getPendingReports() {
      const collection = await getCollection();

      const reports = await collection
        .find({ status: "pending" })
        .sort({ created_at: 1 })
        .toArray();

      return reports.map(serialize);
    },

    async reviewReport(reportId, adminId, status, session) {
      if (
        !ObjectId.isValid(reportId) ||
        !ObjectId.isValid(adminId) ||
        !["approved", "rejected"].includes(status)
      ) {
        return undefined;
      }

      const collection = await getCollection();

      const result = await collection.findOneAndUpdate(
        {
          _id: new ObjectId(reportId),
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

      const updatedReport = result?.value ?? result;

      return serialize(updatedReport);
    },
  };
}

module.exports = {
  createReportModel,
  REPORT_TYPES,
  REPORT_STATUSES,
};
