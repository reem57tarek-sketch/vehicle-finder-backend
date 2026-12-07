const express = require("express");
const { createRequestController } = require("../controllers/requestController");
const { validate } = require("../middleware/validate");

module.exports = (Request, Vehicle, authMiddleware) => {
  const router = express.Router();

  const controller = createRequestController(Request, Vehicle);

  router.use((req, res, next) => {
    req.logBaseUrl = req.baseUrl;
    next();
  });

  router.post(
    "/",
    authMiddleware,
    validate({
      vehicle_id: { max: 100 },
      proof_document: { max: 2048 },
    }),
    controller.createRequest
  );

  router.get(
    "/my-requests",
    authMiddleware,
    controller.getMyRequests
  );

  router.get(
    "/:requestId",
    authMiddleware,
    controller.getRequestById
  );

  return router;
};