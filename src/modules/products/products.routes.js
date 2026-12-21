const express = require("express");
const { verifyToken, optionalAuth, verifySeller, verifyAdmin } = require("../../middlewares/auth.middleware");
const controller = require("./products.controller");

const router = express.Router();

router.get("/", controller.getPublicProducts);
router.get("/featured", controller.getFeaturedProducts);
router.get("/trending", controller.getTrendingProducts);
router.get("/compare", controller.compareProducts);

router.get("/seller/my", verifyToken, verifySeller, controller.getMyProducts);
router.post("/", verifyToken, verifySeller, controller.createProduct);
router.patch("/:id", verifyToken, verifySeller, controller.updateProduct);
router.delete("/:id", verifyToken, verifySeller, controller.deleteProduct);

router.get("/admin/all", verifyToken, verifyAdmin, controller.listAllProductsAdmin);
router.patch("/:id/status", verifyToken, verifyAdmin, controller.updateProductStatusAdmin);
router.delete("/admin/:id", verifyToken, verifyAdmin, controller.hardDeleteProductAdmin);

router.get("/:id", optionalAuth, controller.getProductById);

module.exports = router;
