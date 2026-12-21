const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const env = require("./config/env");
const { notFoundHandler, errorHandler } = require("./middlewares/error.middleware");

const usersRoutes = require("./modules/users/users.routes");
const categoriesRoutes = require("./modules/categories/categories.routes");
const productsRoutes = require("./modules/products/products.routes");
const ordersRoutes = require("./modules/orders/orders.routes");
const reviewsRoutes = require("./modules/reviews/reviews.routes");
const sellerApplicationsRoutes = require("./modules/sellerApplications/sellerApplications.routes");
const dashboardRoutes = require("./modules/dashboard/dashboard.routes");
const aiRoutes = require("./modules/ai/ai.routes");

const app = express();

app.use(
  cors({
    origin: [env.CLIENT_URL, "http://localhost:3000"],
    credentials: true,
  })
);
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "PixelMart API Server is running",
    timestamp: new Date().toISOString(),
  });
});

app.get("/api/health", (req, res) => {
  res.json({ success: true, status: "ok" });
});

app.use("/api/users", usersRoutes);
app.use("/api/categories", categoriesRoutes);
app.use("/api/products", productsRoutes);
app.use("/api/orders", ordersRoutes);
app.use("/api/reviews", reviewsRoutes);
app.use("/api/seller-applications", sellerApplicationsRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/ai", aiRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
