const app = require("./src/app");
const env = require("./src/config/env");
const { connectDB } = require("./src/config/db");

async function startServer() {
  try {
    await connectDB();
    app.listen(env.PORT, () => {
      console.log(`PixelMart Server listening on http://localhost:${env.PORT}`);
    });
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
}

startServer();
