const express = require("express");
const { verifyToken, verifyAdmin } = require("../../middlewares/auth.middleware");
const controller = require("./sellerApplications.controller");

const router = express.Router();

router.post("/", verifyToken, controller.submitApplication);
router.get("/me", verifyToken, controller.getMyApplication);

router.get("/", verifyToken, verifyAdmin, controller.listApplicationsAdmin);
router.patch("/:id/review", verifyToken, verifyAdmin, controller.reviewApplicationAdmin);

module.exports = router;
