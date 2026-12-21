const express = require("express");
const { verifyToken, verifyBuyer, verifySeller, verifyAdmin } = require("../../middlewares/auth.middleware");
const controller = require("./orders.controller");

const router = express.Router();

router.post("/", verifyToken, verifyBuyer, controller.createOrder);
router.get("/my", verifyToken, verifyBuyer, controller.getMyOrders);
router.get("/seller/sales", verifyToken, verifySeller, controller.getSellerSales);
router.get("/admin/all", verifyToken, verifyAdmin, controller.listAllOrdersAdmin);

module.exports = router;
