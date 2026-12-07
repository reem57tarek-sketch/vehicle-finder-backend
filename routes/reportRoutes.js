
const express = require("express");
const { createReportController } = require("../controllers/reportController");
const { validate } = require("../middleware/validate");

module.exports = (Report, authMiddleware) => {
  const router = express.Router();

  const controller = createReportController(Report);

  router.use((req, res, next) => {
    req.logBaseUrl = req.baseUrl;
    next();
  });

  router.post(
    "/",
    authMiddleware,
    validate({
      report_type: { max: 10 },
      vehicle_image: { max: 2048 },
      location: { max: 500 },
      masked_plate: { max: 30 },
      brand: { max: 100 },
      model: { max: 100 },
      color: { max: 50 },
    }),
    controller.createReport
  );

  router.get(
    "/my-reports",
    authMiddleware,
    controller.getMyReports
  );

  router.get(
    "/:reportId",
    authMiddleware,
    controller.getReportById
  );

  return router;
};
