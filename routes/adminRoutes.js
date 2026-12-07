
const express = require("express");
const { validate, email, password } = require("../middleware/validate");

module.exports = (controller, adminAuthMiddleware) => {
  const router = express.Router();

  router.use((req, res, next) => {
    req.logBaseUrl = req.baseUrl;
    next();
  });

  // Admin login - Public route
  router.post(
    "/login",
    validate({ email, password }),
    controller.login
  );

  // Get all pending reports - Protected route
  router.get(
    "/reports/pending",
    adminAuthMiddleware,
    controller.getPendingReports
  );

  // Approve a pending report - Protected route
  router.patch(
    "/reports/:reportId/approve",
    adminAuthMiddleware,
    controller.approveReport
  );

  // Reject a pending report - Protected route
  router.patch(
    "/reports/:reportId/reject",
    adminAuthMiddleware,
    controller.rejectReport
  );
  // Get all pending ownership requests
  router.get(
    "/requests/pending",
    adminAuthMiddleware,
    controller.getPendingRequests
  );

  // Approve an ownership request
  router.patch(
    "/requests/:requestId/approve",
    adminAuthMiddleware,
    controller.approveRequest
  );

  // Reject an ownership request
  router.patch(
    "/requests/:requestId/reject",
    adminAuthMiddleware,
    controller.rejectRequest
  );
  return router;
};
