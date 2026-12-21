const express = require("express");
const { verifyToken, verifyAdmin } = require("../../middlewares/auth.middleware");
const controller = require("./users.controller");

const router = express.Router();

router.get("/creators", controller.getFeaturedCreators);
router.get("/creators/:id", controller.getCreatorById);

router.get("/me", verifyToken, controller.getMe);
router.patch("/me", verifyToken, controller.updateMe);
router.get("/wishlist", verifyToken, controller.getWishlist);
router.post("/wishlist/:productId", verifyToken, controller.toggleWishlist);

router.get("/", verifyToken, verifyAdmin, controller.listUsersAdmin);
router.patch("/:id/role", verifyToken, verifyAdmin, controller.updateUserRole);
router.patch("/:id/status", verifyToken, verifyAdmin, controller.updateUserStatus);

module.exports = router;
