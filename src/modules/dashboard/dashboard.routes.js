const express = require("express");
const { verifyToken, verifyBuyer, verifySeller, verifyAdmin } = require("../../middlewares/auth.middleware");
const controller = require("./dashboard.controller");

const router = express.Router();

router.get("/buyer", verifyToken, verifyBuyer, controller.getBuyerOverview);
router.get("/seller", verifyToken, verifySeller, controller.getSellerOverview);
router.get("/admin", verifyToken, verifyAdmin, controller.getAdminOverview);

module.exports = router;
