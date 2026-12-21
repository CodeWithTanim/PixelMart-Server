const { MongoClient } = require("mongodb");
const env = require("./env");

let client;
let db;

async function connectDB() {
  if (db) return db;

  if (!env.MONGODB_URI) {
    throw new Error("MONGODB_URI is not defined in environment variables.");
  }

  client = new MongoClient(env.MONGODB_URI);
  await client.connect();
  db = client.db(env.MONGODB_DATABASE_NAME);

  await createIndexes(db);
  console.log(`Connected to MongoDB database: ${env.MONGODB_DATABASE_NAME}`);
  return db;
}

function getDB() {
  if (!db) {
    throw new Error("Database not initialized. Call connectDB() first.");
  }
  return db;
}

function getCollections() {
  const database = getDB();
  return {
    users: database.collection("user"), // Better Auth uses 'user' collection by default
    sessions: database.collection("session"), // Better Auth uses 'session' collection
    products: database.collection("products"),
    categories: database.collection("categories"),
    orders: database.collection("orders"),
    reviews: database.collection("reviews"),
    sellerApplications: database.collection("sellerApplications"),
  };
}

async function createIndexes(database) {
  try {
    const products = database.collection("products");
    await products.createIndex({ name: "text", shortDescription: "text", fullDescription: "text", tags: "text" });
    await products.createIndex({ status: 1, category: 1, price: 1 });
    await products.createIndex({ status: 1, totalSales: -1 });
    await products.createIndex({ status: 1, createdAt: -1 });
    await products.createIndex({ sellerId: 1 });
    await products.createIndex({ fileType: 1 });

    const orders = database.collection("orders");
    await orders.createIndex({ buyerId: 1, createdAt: -1 });
    await orders.createIndex({ "items.sellerId": 1, paymentStatus: 1 });
    await orders.createIndex({ orderId: 1 }, { unique: true, sparse: true });

    const reviews = database.collection("reviews");
    await reviews.createIndex({ productId: 1, createdAt: -1 });
    await reviews.createIndex({ buyerId: 1, productId: 1 });

    const sellerApplications = database.collection("sellerApplications");
    await sellerApplications.createIndex({ userId: 1 }, { unique: true });
    await sellerApplications.createIndex({ status: 1 });
  } catch (err) {
    console.warn("Index creation warning:", err.message);
  }
}

module.exports = {
  connectDB,
  getDB,
  getCollections,
};
