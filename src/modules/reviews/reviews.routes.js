const express = require("express");
const { verifyToken, verifyBuyer, verifySeller, verifyAdmin } = require("../../middlewares/auth.middleware");
const controller = require("./reviews.controller");

const router = express.Router();

router.get("/featured", controller.getFeaturedReviews);
router.get("/product/:productId", controller.getProductReviews);

router.post("/", verifyToken, verifyBuyer, controller.createReview);
router.get("/my", verifyToken, verifyBuyer, controller.getMyReviews);
router.patch("/:id", verifyToken, verifyBuyer, controller.updateMyReview);
router.delete("/:id", verifyToken, controller.deleteReview);

router.get("/seller/my", verifyToken, verifySeller, controller.getSellerReviews);
router.get("/admin/all", verifyToken, verifyAdmin, controller.listAllReviewsAdmin);

module.exports = router;
