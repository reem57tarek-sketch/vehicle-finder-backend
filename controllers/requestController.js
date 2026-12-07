const { ObjectId } = require("mongodb");
const AppError = require("../utils/AppError");

function createRequestController(Request, Vehicle) {
  const createRequest = async (req, res, next) => {
    try {
      const { vehicle_id, proof_document } = req.body;

      if (!vehicle_id || !proof_document) {
        throw new AppError(400, "All request fields are required");
      }

      if (!ObjectId.isValid(vehicle_id)) {
        throw new AppError(400, "Invalid vehicle ID");
      }

      const vehicle = await Vehicle.getVehicleById(vehicle_id);

      if (!vehicle || vehicle.status !== "available") {
        throw new AppError(404, "Available vehicle not found");
      }

      if (vehicle.reserved_request_id) {
       throw new AppError( 409,"Vehicle is already reserved","VEHICLE_ALREADY_RESERVED");
      }

      const request = await Request.createRequest({
        user_id: req.user.user_id,
        vehicle_id,
        proof_document,
      });

      return res.status(201).json({
        message: "Ownership request created successfully",
        request,
      });
    } catch (error) {
      return next(error);
    }
  };

  const getMyRequests = async (req, res, next) => {
    try {
      const requests = await Request.getRequestsByUser(
        req.user.user_id
      );

      return res.status(200).json({
        message: "Your requests retrieved successfully",
        count: requests.length,
        requests,
      });
    } catch (error) {
      return next(error);
    }
  };

  const getRequestById = async (req, res, next) => {
  try {
    if (!ObjectId.isValid(req.params.requestId)) {
      throw new AppError(400, "Invalid request ID");
    }

    const request = await Request.getRequestById(
      req.params.requestId
    );

    if (!request) {
      throw new AppError(404, "Request not found");
    }

    if (request.user_id !== req.user.user_id) {
      throw new AppError(
        403,
        "You are not allowed to view this request"
      );
    }

    return res.status(200).json({
      message: "Request retrieved successfully",
      request,
    });
  } catch (error) {
    return next(error);
  }
};

  return {
    createRequest,
    getMyRequests,
    getRequestById,
  };
}

module.exports = { createRequestController };