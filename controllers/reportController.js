
const AppError = require("../utils/AppError");

function createReportController(Report) {
  const createReport = async (req, res, next) => {
    try {
      const {
        report_type,
        vehicle_image,
        location,
        masked_plate,
        brand,
        model,
        color,
      } = req.body;

      if (!report_type || !vehicle_image || !location ||
          !masked_plate || !brand || !model || !color) {
        throw new AppError(400, "All report fields are required");
      }

      if (!["lost", "found"].includes(report_type)) {
        throw new AppError(400, "report_type must be lost or found");
      }

      const report = await Report.createReport({
        user_id: req.user.user_id,
        report_type,
        vehicle_image,
        location,
        masked_plate,
        brand,
        model,
        color,
      });

      res.status(201).json({
        message: "Report created successfully and is waiting for review",
        report,
      });
    } catch (error) {
      next(error);
    }
  };

  const getMyReports = async (req, res, next) => {
    try {
      const reports = await Report.getReportsByUser(req.user.user_id);

      res.status(200).json({
        message: "Your reports retrieved successfully",
        count: reports.length,
        reports,
      });
    } catch (error) {
      next(error);
    }
  };

  const getReportById = async (req, res, next) => {
    try {
      const report = await Report.getReportById(req.params.reportId);

      if (!report) {
        throw new AppError(404, "Report not found");
      }

      if (report.user_id.toString() !== req.user.user_id) {
        throw new AppError(403, "You are not allowed to view this report");
      }

      res.status(200).json({
        message: "Report retrieved successfully",
        report,
      });
    } catch (error) {
      next(error);
    }
  };

  return {
    createReport,
    getMyReports,
    getReportById,
  };
}

module.exports = { createReportController };
