
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { ObjectId } = require("mongodb");
const AppError = require("../utils/AppError");

function createAdminController(
  Admin,
  Report,
  Vehicle,
  Request,
  database,
  config
) {
  const login = async (req, res, next) => {
    try {
      const { email, password } = req.body;

      const admin = await Admin.getAdminForLogin(
        email.trim().toLowerCase()
      );

      if (!admin) {
        throw new AppError(401, "Invalid email or password");
      }

      const isPasswordCorrect = await bcrypt.compare(
        password,
        admin.password_hash
      );

      if (!isPasswordCorrect) {
        throw new AppError(401, "Invalid email or password");
      }

      if (!admin.is_active) {
        throw new AppError(403, "Admin account is inactive");
      }

      const updatedAdmin = await Admin.updateLastLogin(admin.admin_id);

      if (!updatedAdmin) {
        throw new AppError(403, "Admin account is inactive");
      }

      const token = jwt.sign(
        {
          admin_id: admin.admin_id,
          email: admin.email,
        },
        config.jwtSecret,
        { expiresIn: "1h", algorithm: "HS256" }
      );

      return res.status(200).json({
        message: "Admin login successful",
        token,
        admin: {
          admin_id: updatedAdmin.admin_id,
          full_name: updatedAdmin.full_name,
          email: updatedAdmin.email,
          is_active: updatedAdmin.is_active,
        },
      });
    } catch (error) {
      return next(error);
    }
  };

  const getPendingReports = async (req, res, next) => {
    try {
      const reports = await Report.getPendingReports();

      return res.status(200).json({
        message: "Pending reports retrieved successfully",
        count: reports.length,
        reports,
      });
    } catch (error) {
      return next(error);
    }
  };

  const reviewReport = (status) => async (req, res, next) => {
    try {
      const { reportId } = req.params;

      if (!ObjectId.isValid(reportId)) {
        throw new AppError(
          400,
          "Invalid report ID",
          "VALIDATION_ERROR"
        );
      }

      const existingReport = await Report.getReportById(reportId);

      if (!existingReport) {
        throw new AppError(
          404,
          "Report not found",
          "REPORT_NOT_FOUND"
        );
      }

      if (existingReport.status !== "pending") {
        throw new AppError(
          409,
          "Report has already been reviewed",
          "REPORT_ALREADY_REVIEWED"
        );
      }

      const report = await database.withTransaction(async (session) => {
        const reviewedReport = await Report.reviewReport(
          reportId,
          req.admin.admin_id,
          status,
          session
        );

        if (!reviewedReport) {
          throw new AppError(
            409,
            "Report has already been reviewed",
            "REPORT_ALREADY_REVIEWED"
          );
        }

        if (
          status === "approved" &&
          reviewedReport.report_type === "found"
        ) {
          await Vehicle.createVehicle(
            {
              report_id: reviewedReport.report_id,
              reported_by: reviewedReport.user_id,
              vehicle_image: reviewedReport.vehicle_image,
              location: reviewedReport.location,
              masked_plate: reviewedReport.masked_plate,
              brand: reviewedReport.brand,
              model: reviewedReport.model,
              color: reviewedReport.color,
            },
            session
          );
        }

        return reviewedReport;
      });

      return res.status(200).json({
        message: `Report ${status} successfully`,
        report,
      });
    } catch (error) {
      return next(error);
    }
  };

  const getPendingRequests = async (req, res, next) => {
    try {
      const requests = await Request.getPendingRequests();

      return res.status(200).json({
        message: "Pending requests retrieved successfully",
        count: requests.length,
        requests,
      });
    } catch (error) {
      return next(error);
    }
  };
  const reviewOwnershipRequest = (status) => async (req, res, next) => {
    try {
      const { requestId } = req.params;

      if (!ObjectId.isValid(requestId)) {
        throw new AppError(
          400,
          "Invalid request ID",
          "VALIDATION_ERROR"
        );
      }

      const existingRequest = await Request.getRequestById(requestId);

      if (!existingRequest) {
        throw new AppError(
          404,
          "Ownership request not found",
          "REQUEST_NOT_FOUND"
        );
      }

      if (existingRequest.status !== "pending") {
        throw new AppError(
          409,
          "Ownership request has already been reviewed",
          "REQUEST_ALREADY_REVIEWED"
        );
      }

      const reviewedRequest = await database.withTransaction(
        async (session) => {
          if (status === "approved") {
            const reservedVehicle = await Vehicle.reserveVehicle(
              existingRequest.vehicle_id,
              requestId,
              session
            );

            if (!reservedVehicle) {
              throw new AppError(
                409,
                "Vehicle is already reserved or unavailable",
                "VEHICLE_ALREADY_RESERVED"
              );
            }
          }

          const result = await Request.reviewRequest(
            requestId,
            req.admin.admin_id,
            status,
            session
          );

          if (!result) {
            throw new AppError(
              409,
              "Ownership request has already been reviewed",
              "REQUEST_ALREADY_REVIEWED"
            );
          }

          return result;
        }
      );

      return res.status(200).json({
        message: `Ownership request ${status} successfully`,
        request: reviewedRequest,
      });
    } catch (error) {
      return next(error);
    }
  };


  return {
    login,
    getPendingReports,
    approveReport: reviewReport("approved"),
    rejectReport: reviewReport("rejected"),
    getPendingRequests,
    approveRequest: reviewOwnershipRequest("approved"),
    rejectRequest: reviewOwnershipRequest("rejected"),
  };
}

module.exports = { createAdminController };
