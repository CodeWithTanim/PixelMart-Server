const express = require("express");
const { verifyToken, verifyAdmin } = require("../../middlewares/auth.middleware");
const controller = require("./categories.controller");

const router = express.Router();

router.get("/", controller.getCategories);
router.post("/", verifyToken, verifyAdmin, controller.createCategory);
router.delete("/:id", verifyToken, verifyAdmin, controller.deleteCategory);

module.exports = router;
