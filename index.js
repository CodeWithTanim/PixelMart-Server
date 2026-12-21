const app = require("./src/app");
const env = require("./src/config/env");
const { connectDB } = require("./src/config/db");

// Connect to MongoDB on startup
connectDB().catch((err) => {
  console.error("MongoDB connection error:", err);
});

// Start listening when running locally / on standard Node host
if (require.main === module) {
  app.listen(env.PORT, () => {
    console.log(`PixelMart Server listening on http://localhost:${env.PORT}`);
  });
}

// Export app for serverless platforms like Vercel
module.exports = app;
