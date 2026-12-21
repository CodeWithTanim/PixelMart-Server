const express = require("express");
const controller = require("./ai.controller");

const router = express.Router();

router.post("/recommend", controller.recommendProducts);

module.exports = router;
