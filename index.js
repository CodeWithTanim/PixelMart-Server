const path = require("path");
const dotenv = require("dotenv");
const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");
const { MongoClient, ObjectId } = require("mongodb");
const Stripe = require("stripe");

dotenv.config({ path: path.resolve(process.cwd(), ".env") });
dotenv.config({ path: path.resolve(process.cwd(), "../.env") });

const PORT = process.env.PORT || 5000;
const MONGODB_URI = process.env.MONGODB_URI;
const MONGODB_DATABASE_NAME = process.env.MONGODB_DATABASE_NAME || "PixelMart";
const BETTER_AUTH_SECRET = process.env.BETTER_AUTH_SECRET;
const CLIENT_URL = process.env.CLIENT_URL || "http://localhost:3000";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;

let client;
let db;

async function connectDB() {
  if (db) return db;
  if (!MONGODB_URI) throw new Error("MONGODB_URI is not defined.");
  client = new MongoClient(MONGODB_URI);
  await client.connect();
  db = client.db(MONGODB_DATABASE_NAME);

  try {
    const products = db.collection("products");
    await products.createIndex({ name: "text", shortDescription: "text", fullDescription: "text", tags: "text" });
    await products.createIndex({ status: 1, category: 1, price: 1 });
    await products.createIndex({ status: 1, totalSales: -1 });
    await products.createIndex({ status: 1, createdAt: -1 });
    await products.createIndex({ sellerId: 1 });
    await products.createIndex({ fileType: 1 });

    const orders = db.collection("orders");
    await orders.createIndex({ buyerId: 1, createdAt: -1 });
    await orders.createIndex({ "items.sellerId": 1, paymentStatus: 1 });
    await orders.createIndex({ orderId: 1 }, { unique: true, sparse: true });

    const reviews = db.collection("reviews");
    await reviews.createIndex({ productId: 1, createdAt: -1 });
    await reviews.createIndex({ buyerId: 1, productId: 1 });

    const sellerApplications = db.collection("sellerApplications");
    await sellerApplications.createIndex({ userId: 1 }, { unique: true });
    await sellerApplications.createIndex({ status: 1 });
  } catch (err) {
    console.warn("Index creation warning:", err.message);
  }

  console.log(`Connected to MongoDB database: ${MONGODB_DATABASE_NAME}`);
  return db;
}

function getCollections() {
  return {
    users: db.collection("user"),
    sessions: db.collection("session"),
    products: db.collection("products"),
    categories: db.collection("categories"),
    orders: db.collection("orders"),
    reviews: db.collection("reviews"),
    sellerApplications: db.collection("sellerApplications"),
  };
}

// --- Auth Middlewares ---
function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) return authHeader.slice(7).trim();
  if (req.cookies) {
    return req.cookies["better-auth.session_token"] || req.cookies["__Secure-better-auth.session_token"] || null;
  }
  return null;
}

async function resolveUserFromToken(token) {
  if (!token) return null;
  await connectDB();
  const { users, sessions } = getCollections();

  try {
    const decoded = jwt.verify(token, BETTER_AUTH_SECRET);
    const userId = decoded.sub || decoded.id || decoded.userId;
    if (userId) {
      const query = ObjectId.isValid(userId) ? { $or: [{ _id: new ObjectId(userId) }, { id: userId }] } : { id: userId };
      const user = await users.findOne(query);
      if (user) return user;
    }
  } catch {}

  const rawSessionToken = token.includes(".") ? token.split(".")[0] : token;
  const session = await sessions.findOne({ $or: [{ token: rawSessionToken }, { token }] });
  if (!session) return null;
  if (session.expiresAt && new Date(session.expiresAt) < new Date()) return { expired: true };

  const userQuery = ObjectId.isValid(session.userId)
    ? { $or: [{ _id: new ObjectId(session.userId) }, { id: String(session.userId) }] }
    : { id: String(session.userId) };
  return await users.findOne(userQuery);
}

async function verifyToken(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) return res.status(401).json({ success: false, message: "Authentication required." });
    const user = await resolveUserFromToken(token);
    if (!user) return res.status(401).json({ success: false, message: "Invalid authentication token." });
    if (user.expired) return res.status(401).json({ success: false, message: "Session expired." });
    if (user.status === "blocked") {
      return res.status(403).json({ success: false, message: "Your account has been blocked by an administrator." });
    }
    req.user = {
      id: String(user._id),
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role || "buyer",
      status: user.status || "active",
      image: user.image || "",
    };
    next();
  } catch {
    return res.status(401).json({ success: false, message: "Authentication failed." });
  }
}

async function optionalAuth(req, res, next) {
  try {
    const token = extractToken(req);
    if (token) {
      const user = await resolveUserFromToken(token);
      if (user && !user.expired && user.status !== "blocked") {
        req.user = {
          id: String(user._id),
          _id: user._id,
          name: user.name,
          email: user.email,
          role: user.role || "buyer",
          status: user.status || "active",
          image: user.image || "",
        };
      }
    }
  } catch {}
  next();
}

function requireRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required." });
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: `Access denied. Required role: ${allowedRoles.join(" or ")}.` });
    }
    next();
  };
}

const verifyAdmin = requireRoles("admin");
const verifySeller = requireRoles("seller", "admin");
const verifyBuyer = requireRoles("buyer", "seller", "admin");

const app = express();
app.use(cors({ origin: [CLIENT_URL, "http://localhost:3000"], credentials: true }));
app.post("/api/payments/stripe/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  try {
    await connectDB();
    const { orders, products } = getCollections();
    const event = JSON.parse(req.body.toString());
    if (event.type === "checkout.session.completed") {
      const session = event.data?.object;
      const orderId = session?.metadata?.orderId;
      if (orderId) {
        const order = await orders.findOne({ orderId });
        if (order && order.paymentStatus !== "paid") {
          await orders.updateOne(
            { orderId },
            { $set: { paymentStatus: "paid", orderStatus: "completed", validatedAt: new Date(), stripeSessionId: session.id } }
          );
          await Promise.all(order.items.map((i) => products.updateOne({ _id: new ObjectId(i.productId) }, { $inc: { totalSales: 1 } })));
        }
      }
    } else if (event.type === "checkout.session.expired" || event.type === "payment_intent.payment_failed") {
      const obj = event.data?.object;
      const orderId = obj?.metadata?.orderId;
      if (orderId) {
        await orders.updateOne({ orderId }, { $set: { paymentStatus: "failed", orderStatus: "cancelled" } });
      }
    }
    res.json({ received: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());

// Ensure DB connected for every request (serverless-safe)
app.use(async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (err) {
    next(err);
  }
});

app.get("/", (req, res) => {
  res.json({ success: true, message: "PixelMart API Server is running", timestamp: new Date().toISOString() });
});

app.get("/api/health", (req, res) => {
  res.json({ success: true, status: "ok" });
});

// --- Users & Creators ---
app.get("/api/users/creators", async (req, res, next) => {
  try {
    const { users } = getCollections();
    const creators = await users.aggregate([
      { $match: { role: "seller", status: { $ne: "blocked" } } },
      {
        $lookup: {
          from: "products",
          let: { sellerIdStr: { $toString: "$_id" } },
          pipeline: [{ $match: { $expr: { $and: [{ $eq: ["$sellerId", "$$sellerIdStr"] }, { $eq: ["$status", "approved"] }] } } }],
          as: "approvedProducts",
        },
      },
      { $project: { name: 1, image: 1, storeName: 1, bio: 1, isVerifiedSeller: 1, productCount: { $size: "$approvedProducts" } } },
      { $sort: { productCount: -1 } },
      { $limit: 6 },
    ]).toArray();
    res.json({ success: true, data: creators });
  } catch (err) { next(err); }
});

app.get("/api/users/creators/:id", async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid creator ID." });
    const { users, products } = getCollections();
    const creator = await users.findOne(
      { _id: new ObjectId(id), role: { $in: ["seller", "admin"] } },
      { projection: { name: 1, image: 1, storeName: 1, storeDescription: 1, bio: 1, isVerifiedSeller: 1, createdAt: 1 } }
    );
    if (!creator) return res.status(404).json({ success: false, message: "Creator not found." });
    const creatorProducts = await products.find({ sellerId: id, status: "approved" }, { projection: { fileStorageKey: 0 } }).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, data: { creator, products: creatorProducts } });
  } catch (err) { next(err); }
});

app.get("/api/users/me", verifyToken, async (req, res, next) => {
  try {
    const { users } = getCollections();
    const user = await users.findOne({ _id: new ObjectId(req.user.id) }, { projection: { password: 0 } });
    if (!user) return res.status(404).json({ success: false, message: "User not found." });
    res.json({ success: true, data: user });
  } catch (err) { next(err); }
});

app.patch("/api/users/me", verifyToken, async (req, res, next) => {
  try {
    const { users } = getCollections();
    const { name, image, phone, bio, storeName, storeDescription } = req.body;
    const updates = { updatedAt: new Date() };
    if (typeof name === "string" && name.trim()) updates.name = name.trim();
    if (typeof image === "string") updates.image = image.trim();
    if (typeof phone === "string") updates.phone = phone.trim();
    if (typeof bio === "string") updates.bio = bio.trim();
    if (req.user.role === "seller" || req.user.role === "admin") {
      if (typeof storeName === "string") updates.storeName = storeName.trim();
      if (typeof storeDescription === "string") updates.storeDescription = storeDescription.trim();
    }
    await users.updateOne({ _id: new ObjectId(req.user.id) }, { $set: updates });
    const updated = await users.findOne({ _id: new ObjectId(req.user.id) }, { projection: { password: 0 } });
    res.json({ success: true, message: "Profile updated.", data: updated });
  } catch (err) { next(err); }
});

app.get("/api/users/wishlist", verifyToken, async (req, res, next) => {
  try {
    const { users, products } = getCollections();
    const user = await users.findOne({ _id: new ObjectId(req.user.id) });
    const ids = (user?.wishlist || []).filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
    if (ids.length === 0) return res.json({ success: true, data: [] });
    const items = await products.find({ _id: { $in: ids }, status: "approved" }, { projection: { fileStorageKey: 0 } }).toArray();
    res.json({ success: true, data: items });
  } catch (err) { next(err); }
});

app.post("/api/users/wishlist/:productId", verifyToken, async (req, res, next) => {
  try {
    const { productId } = req.params;
    if (!ObjectId.isValid(productId)) return res.status(400).json({ success: false, message: "Invalid product ID." });
    const { users, products } = getCollections();
    const product = await products.findOne({ _id: new ObjectId(productId), status: "approved" });
    if (!product) return res.status(404).json({ success: false, message: "Approved product not found." });
    const user = await users.findOne({ _id: new ObjectId(req.user.id) });
    const exists = (user?.wishlist || []).includes(productId);
    await users.updateOne(
      { _id: new ObjectId(req.user.id) },
      exists ? { $pull: { wishlist: productId } } : { $addToSet: { wishlist: productId } }
    );
    res.json({ success: true, wishlisted: !exists, message: exists ? "Removed from wishlist." : "Added to wishlist." });
  } catch (err) { next(err); }
});

app.get("/api/users", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { users } = getCollections();
    const items = await users.find({}, { projection: { password: 0 } }).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, data: items });
  } catch (err) { next(err); }
});

app.patch("/api/users/:id/role", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { role } = req.body;
    if (!ObjectId.isValid(id) || !["buyer", "seller", "admin"].includes(role)) {
      return res.status(400).json({ success: false, message: "Invalid user ID or role." });
    }
    const { users } = getCollections();
    const target = await users.findOne({ _id: new ObjectId(id) });
    if (!target) return res.status(404).json({ success: false, message: "User not found." });
    if (target.role === "admin" && role !== "admin") {
      const activeAdmins = await users.countDocuments({ role: "admin", status: { $ne: "blocked" } });
      if (activeAdmins <= 1) return res.status(400).json({ success: false, message: "Cannot demote the only active Admin." });
    }
    await users.updateOne({ _id: new ObjectId(id) }, { $set: { role, updatedAt: new Date() } });
    res.json({ success: true, message: `User role updated to ${role}.` });
  } catch (err) { next(err); }
});

app.patch("/api/users/:id/status", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    if (!ObjectId.isValid(id) || !["active", "blocked"].includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid user ID or status." });
    }
    const { users } = getCollections();
    const target = await users.findOne({ _id: new ObjectId(id) });
    if (!target) return res.status(404).json({ success: false, message: "User not found." });
    if (target.role === "admin" && status === "blocked") {
      const activeAdmins = await users.countDocuments({ role: "admin", status: { $ne: "blocked" } });
      if (activeAdmins <= 1) return res.status(400).json({ success: false, message: "Cannot block the only active Admin." });
    }
    await users.updateOne({ _id: new ObjectId(id) }, { $set: { status, updatedAt: new Date() } });
    res.json({ success: true, message: `User status updated to ${status}.` });
  } catch (err) { next(err); }
});

// --- Categories ---
app.patch("/api/users/:id/verify", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid user ID." });
    const { users } = getCollections();
    const target = await users.findOne({ _id: new ObjectId(id) });
    if (!target) return res.status(404).json({ success: false, message: "User not found." });
    const nextVal = !target.isVerifiedSeller;
    await users.updateOne({ _id: new ObjectId(id) }, { $set: { isVerifiedSeller: nextVal, updatedAt: new Date() } });
    res.json({ success: true, isVerifiedSeller: nextVal, message: nextVal ? "Seller verified." : "Verification removed." });
  } catch (err) { next(err); }
});

app.get("/api/categories", async (req, res, next) => {
  try {
    const { categories } = getCollections();
    const filter = req.query.all === "true" ? {} : { isActive: { $ne: false } };
    const list = await categories.find(filter).sort({ name: 1 }).toArray();
    res.json({ success: true, data: list });
  } catch (err) { next(err); }
});

app.post("/api/categories", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { name, slug, description, image, status } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ success: false, message: "Category name is required." });
    const { categories } = getCollections();
    const finalSlug = (slug || name).toLowerCase().trim().replace(/[^a-z0-9]+/g, "-");
    const dup = await categories.findOne({ $or: [{ slug: finalSlug }, { name: { $regex: `^${name.trim()}$`, $options: "i" } }] });
    if (dup) return res.status(409).json({ success: false, message: "Category name or slug already exists." });
    const isActive = status !== "inactive";
    const doc = {
      name: name.trim(),
      slug: finalSlug,
      description: (description || "").trim(),
      image: (image || "").trim(),
      status: isActive ? "active" : "inactive",
      isActive,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const result = await categories.insertOne(doc);
    res.status(201).json({ success: true, data: { ...doc, _id: result.insertedId } });
  } catch (err) { next(err); }
});

app.patch("/api/categories/:id", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid category ID." });
    const { categories } = getCollections();
    const updates = { updatedAt: new Date() };
    if (req.body.name) {
      updates.name = req.body.name.trim();
      updates.slug = (req.body.slug || req.body.name).toLowerCase().trim().replace(/[^a-z0-9]+/g, "-");
    }
    if (req.body.description !== undefined) updates.description = String(req.body.description).trim();
    if (req.body.image !== undefined) updates.image = String(req.body.image).trim();
    if (req.body.status !== undefined) {
      updates.status = req.body.status === "inactive" ? "inactive" : "active";
      updates.isActive = updates.status === "active";
    }
    await categories.updateOne({ _id: new ObjectId(id) }, { $set: updates });
    res.json({ success: true, message: "Category updated." });
  } catch (err) { next(err); }
});

app.delete("/api/categories/:id", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid category ID." });
    const { categories } = getCollections();
    await categories.deleteOne({ _id: new ObjectId(id) });
    res.json({ success: true, message: "Category deleted." });
  } catch (err) { next(err); }
});

// --- Products ---
app.get("/api/products", async (req, res, next) => {
  try {
    const { products } = getCollections();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(48, Math.max(1, parseInt(req.query.limit, 10) || 12));
    const search = (req.query.search || "").trim();
    const category = (req.query.category || "").trim();
    const fileType = (req.query.fileType || "").trim();
    const minPrice = parseFloat(req.query.minPrice);
    const maxPrice = parseFloat(req.query.maxPrice);
    const minRating = parseFloat(req.query.minRating);
    const sort = (req.query.sort || "newest").trim();

    const filter = { status: "approved" };
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: "i" } },
        { shortDescription: { $regex: search, $options: "i" } },
        { fullDescription: { $regex: search, $options: "i" } },
        { tags: { $elemMatch: { $regex: search, $options: "i" } } },
      ];
    }
    if (category && category !== "all") filter.category = { $regex: `^${category}$`, $options: "i" };
    if (fileType && fileType !== "all") filter.fileType = { $regex: `^${fileType}$`, $options: "i" };
    if (!Number.isNaN(minPrice) || !Number.isNaN(maxPrice)) {
      filter.price = {};
      if (!Number.isNaN(minPrice)) filter.price.$gte = minPrice;
      if (!Number.isNaN(maxPrice)) filter.price.$lte = maxPrice;
    }
    if (!Number.isNaN(minRating) && minRating > 0) filter.averageRating = { $gte: minRating };

    let sortStage = { createdAt: -1 };
    if (sort === "price_asc") sortStage = { price: 1 };
    else if (sort === "price_desc") sortStage = { price: -1 };
    else if (sort === "best_selling") sortStage = { totalSales: -1, averageRating: -1 };

    const totalCount = await products.countDocuments(filter);
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const items = await products.find(filter, { projection: { fileStorageKey: 0 } }).sort(sortStage).skip((page - 1) * limit).limit(limit).toArray();

    res.json({ success: true, data: items, pagination: { totalCount, currentPage: page, totalPages, pageSize: limit } });
  } catch (err) { next(err); }
});

app.get("/api/products/featured", async (req, res, next) => {
  try {
    const { products } = getCollections();
    const items = await products.find({ status: "approved" }, { projection: { fileStorageKey: 0 } }).sort({ isFeatured: -1, averageRating: -1 }).limit(6).toArray();
    res.json({ success: true, data: items });
  } catch (err) { next(err); }
});

app.get("/api/products/trending", async (req, res, next) => {
  try {
    const { products } = getCollections();
    const items = await products.find({ status: "approved" }, { projection: { fileStorageKey: 0 } }).sort({ totalSales: -1 }).limit(6).toArray();
    res.json({ success: true, data: items });
  } catch (err) { next(err); }
});

app.get("/api/products/seller/my", verifyToken, verifySeller, async (req, res, next) => {
  try {
    const { products } = getCollections();
    const items = await products.find({ sellerId: req.user.id }).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, data: items });
  } catch (err) { next(err); }
});

app.post("/api/products", verifyToken, verifySeller, async (req, res, next) => {
  try {
    const { name, category, categoryId, shortDescription, fullDescription, thumbnail, previewImages, fileStorageKey, price, discountPrice, tags, fileType, fileSize } = req.body;
    if (!name || !category || !shortDescription || !fullDescription || !thumbnail || !fileType || !fileSize) {
      return res.status(400).json({ success: false, message: "All required product fields must be provided." });
    }
    const allowedFileTypes = ["ZIP", "FIG", "PDF", "SVG", "PPTX", "RAR", "PSD", "AI"];
    if (!allowedFileTypes.includes(fileType.trim().toUpperCase())) {
      return res.status(400).json({ success: false, message: `Unsupported file type. Allowed: ${allowedFileTypes.join(", ")}` });
    }
    const numericPrice = Number(price);
    const numericDiscount = discountPrice ? Number(discountPrice) : null;
    if (Number.isNaN(numericPrice) || numericPrice < 0) {
      return res.status(400).json({ success: false, message: "Valid regular price is required." });
    }
    if (numericDiscount !== null && (Number.isNaN(numericDiscount) || numericDiscount < 0 || numericDiscount >= numericPrice)) {
      return res.status(400).json({ success: false, message: "Discount price must be less than regular price." });
    }
    const { products } = getCollections();
    const slug = `${name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString().slice(-4)}`;
    const doc = {
      name: name.trim(),
      slug,
      categoryId: categoryId || null,
      category: category.trim(),
      shortDescription: shortDescription.trim(),
      fullDescription: fullDescription.trim(),
      thumbnail: thumbnail.trim(),
      previewImages: Array.isArray(previewImages) ? previewImages.filter(Boolean) : [],
      fileStorageKey: (fileStorageKey || `pm_asset_${Date.now()}`).trim(),
      price: numericPrice,
      discountPrice: numericDiscount,
      tags: Array.isArray(tags) ? tags.map((t) => String(t).trim()).filter(Boolean) : String(tags || "").split(",").map((t) => t.trim()).filter(Boolean),
      fileType: fileType.trim().toUpperCase(),
      fileSize: fileSize.trim(),
      sellerId: req.user.id,
      sellerName: req.user.name,
      status: "pending",
      rejectionReason: "",
      totalSales: 0,
      averageRating: 0,
      reviewCount: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const result = await products.insertOne(doc);
    res.status(201).json({ success: true, message: "Product submitted for Admin approval.", data: { ...doc, _id: result.insertedId } });
  } catch (err) { next(err); }
});

app.patch("/api/products/:id", verifyToken, verifySeller, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid product ID." });
    const { products } = getCollections();
    const existing = await products.findOne({ _id: new ObjectId(id) });
    if (!existing) return res.status(404).json({ success: false, message: "Product not found." });
    if (existing.sellerId !== req.user.id && req.user.role !== "admin") {
      return res.status(403).json({ success: false, message: "You can only update your own products." });
    }
    const allowed = ["name", "category", "categoryId", "shortDescription", "fullDescription", "thumbnail", "previewImages", "price", "discountPrice", "tags", "fileType", "fileSize", "fileStorageKey"];
    const updates = { updatedAt: new Date() };
    let needsReapproval = false;
    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        updates[key] = req.body[key];
        if (["name", "fullDescription", "price", "fileStorageKey", "category"].includes(key)) needsReapproval = true;
      }
    }
    if (req.body.status && ["archived", "approved"].includes(req.body.status)) {
      if (req.body.status === "archived" || (existing.status === "archived" && req.body.status === "approved")) {
        updates.status = req.body.status;
      }
    }
    if (needsReapproval && req.user.role !== "admin") {
      updates.status = "pending";
      updates.rejectionReason = "";
    }
    await products.updateOne({ _id: new ObjectId(id) }, { $set: updates });
    res.json({ success: true, message: "Product updated." });
  } catch (err) { next(err); }
});

app.delete("/api/products/:id", verifyToken, verifySeller, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid product ID." });
    const { products } = getCollections();
    const existing = await products.findOne({ _id: new ObjectId(id) });
    if (!existing) return res.status(404).json({ success: false, message: "Product not found." });
    if (existing.sellerId !== req.user.id && req.user.role !== "admin") return res.status(403).json({ success: false, message: "Forbidden." });
    await products.updateOne({ _id: new ObjectId(id) }, { $set: { status: "archived", updatedAt: new Date() } });
    res.json({ success: true, message: "Product archived." });
  } catch (err) { next(err); }
});

app.get("/api/products/admin/all", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { products } = getCollections();
    const items = await products.find({}).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, data: items });
  } catch (err) { next(err); }
});

app.patch("/api/products/:id/status", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status, rejectionReason } = req.body;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid product ID." });
    if (status === "rejected" && (!rejectionReason || !rejectionReason.trim())) {
      return res.status(400).json({ success: false, message: "Rejection reason is required." });
    }
    const { products } = getCollections();
    await products.updateOne(
      { _id: new ObjectId(id) },
      { $set: { status, rejectionReason: status === "rejected" ? rejectionReason.trim() : "", updatedAt: new Date() } }
    );
    res.json({ success: true, message: `Product status updated to ${status}.` });
  } catch (err) { next(err); }
});

app.delete("/api/products/admin/:id", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid product ID." });
    const { products } = getCollections();
    await products.deleteOne({ _id: new ObjectId(id) });
    res.json({ success: true, message: "Product permanently deleted." });
  } catch (err) { next(err); }
});

app.get("/api/products/:id", optionalAuth, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid product ID." });
    const { products } = getCollections();
    const product = await products.findOne({ _id: new ObjectId(id) }, { projection: { fileStorageKey: 0 } });
    if (!product) return res.status(404).json({ success: false, message: "Product not found." });
    const isOwner = req.user && req.user.id === product.sellerId;
    const isAdmin = req.user && req.user.role === "admin";
    if (product.status !== "approved" && !isOwner && !isAdmin) return res.status(404).json({ success: false, message: "Product not available." });
    res.json({ success: true, data: product });
  } catch (err) { next(err); }
});

// --- Stripe Payments ---
app.post("/api/payments/stripe/create-checkout-session", verifyToken, verifyBuyer, async (req, res, next) => {
  try {
    if (!stripe) return res.status(500).json({ success: false, message: "Stripe is not configured on the server." });
    const { items, couponCode } = req.body;
    if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ success: false, message: "Cart items required." });
    const { products, orders } = getCollections();
    const productIds = items.map((i) => i.productId).filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
    const dbProducts = await products.find({ _id: { $in: productIds }, status: "approved" }).toArray();
    if (dbProducts.length === 0) return res.status(404).json({ success: false, message: "No approved products found." });

    let subtotal = 0;
    let productDiscount = 0;
    const orderItems = dbProducts.map((prod) => {
      const regular = Number(prod.price) || 0;
      const effective = prod.discountPrice != null && prod.discountPrice < regular ? Number(prod.discountPrice) : regular;
      subtotal += regular;
      productDiscount += regular - effective;
      return {
        productId: String(prod._id),
        productName: prod.name,
        thumbnail: prod.thumbnail,
        fileType: prod.fileType,
        fileSize: prod.fileSize,
        sellerId: prod.sellerId,
        sellerName: prod.sellerName,
        quantity: 1,
        regularPrice: regular,
        price: effective,
        commission: Number((effective * 0.1).toFixed(2)),
        netEarnings: Number((effective * 0.9).toFixed(2)),
      };
    });

    const normalizedCoupon = (couponCode || "").trim().toUpperCase();
    let couponDiscount = 0;
    if (normalizedCoupon === "PIXEL10") couponDiscount = Number(((subtotal - productDiscount) * 0.1).toFixed(2));
    else if (normalizedCoupon === "WELCOME20") couponDiscount = Number(((subtotal - productDiscount) * 0.2).toFixed(2));

    const totalDiscount = Number((productDiscount + couponDiscount).toFixed(2));
    const finalAmount = Math.max(1, Number((subtotal - totalDiscount).toFixed(2)));
    const orderId = `PM-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
    const transactionId = `STR-${Date.now()}`;

    const orderDoc = {
      orderId,
      transactionId,
      buyerId: req.user.id,
      buyerName: req.user.name,
      buyerEmail: req.user.email,
      items: orderItems,
      subtotal: Number(subtotal.toFixed(2)),
      discount: totalDiscount,
      couponCode: normalizedCoupon || null,
      totalAmount: finalAmount,
      paymentGateway: "Stripe",
      paymentStatus: "pending",
      orderStatus: "pending",
      createdAt: new Date(),
    };
    await orders.insertOne(orderDoc);

    const origin = req.headers.origin || CLIENT_URL.replace(/\/+$/, "");
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: req.user.email,
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: { name: `PixelMart Order ${orderId} (${orderItems.length} items)` },
            unit_amount: Math.round(finalAmount * 100),
          },
          quantity: 1,
        },
      ],
      metadata: { orderId, transactionId },
      success_url: `${origin}/payment/success?orderId=${encodeURIComponent(orderId)}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/payment/cancelled?orderId=${encodeURIComponent(orderId)}`,
    });

    res.json({ success: true, url: session.url, sessionId: session.id, orderId });
  } catch (err) { next(err); }
});

app.get("/api/payments/stripe/verify", verifyToken, verifyBuyer, async (req, res, next) => {
  try {
    if (!stripe) return res.status(500).json({ success: false, message: "Stripe is not configured." });
    const sessionId = req.query.session_id;
    if (!sessionId) return res.status(400).json({ success: false, message: "session_id is required." });
    const session = await stripe.checkout.sessions.retrieve(String(sessionId));
    if (session.payment_status !== "paid") {
      return res.status(400).json({ success: false, message: "Payment is not completed." });
    }
    const orderId = session.metadata?.orderId;
    const { orders, products } = getCollections();
    const order = await orders.findOne({ orderId, buyerId: req.user.id });
    if (!order) return res.status(404).json({ success: false, message: "Order not found." });
    if (order.paymentStatus !== "paid") {
      await orders.updateOne(
        { orderId },
        { $set: { paymentStatus: "paid", orderStatus: "completed", validatedAt: new Date(), stripeSessionId: session.id } }
      );
      await Promise.all(order.items.map((i) => products.updateOne({ _id: new ObjectId(i.productId) }, { $inc: { totalSales: 1 } })));
    }
    res.json({ success: true, message: "Payment verified.", orderId });
  } catch (err) { next(err); }
});

// --- Orders ---
app.post("/api/orders", verifyToken, verifyBuyer, async (req, res, next) => {
  try {
    const { items, couponCode } = req.body;
    if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ success: false, message: "Cart items required." });
    const { products, orders } = getCollections();
    const productIds = items.map((i) => i.productId).filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
    const dbProducts = await products.find({ _id: { $in: productIds }, status: "approved" }).toArray();
    if (dbProducts.length === 0) return res.status(404).json({ success: false, message: "No approved products found." });

    let subtotal = 0;
    let productDiscount = 0;
    const orderItems = dbProducts.map((prod) => {
      const regular = Number(prod.price) || 0;
      const effective = prod.discountPrice != null && prod.discountPrice < regular ? Number(prod.discountPrice) : regular;
      subtotal += regular;
      productDiscount += regular - effective;
      return {
        productId: String(prod._id),
        productName: prod.name,
        thumbnail: prod.thumbnail,
        fileType: prod.fileType,
        fileSize: prod.fileSize,
        sellerId: prod.sellerId,
        sellerName: prod.sellerName,
        quantity: 1,
        regularPrice: regular,
        price: effective,
        commission: Number((effective * 0.1).toFixed(2)),
        netEarnings: Number((effective * 0.9).toFixed(2)),
      };
    });

    const normalizedCoupon = (couponCode || "").trim().toUpperCase();
    let couponDiscount = 0;
    if (normalizedCoupon === "PIXEL10") couponDiscount = Number(((subtotal - productDiscount) * 0.1).toFixed(2));
    else if (normalizedCoupon === "WELCOME20") couponDiscount = Number(((subtotal - productDiscount) * 0.2).toFixed(2));

    const totalDiscount = Number((productDiscount + couponDiscount).toFixed(2));
    const orderDoc = {
      orderId: `PM-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`,
      transactionId: `TXN-${Date.now()}`,
      buyerId: req.user.id,
      buyerName: req.user.name,
      buyerEmail: req.user.email,
      items: orderItems,
      subtotal: Number(subtotal.toFixed(2)),
      discount: totalDiscount,
      couponCode: normalizedCoupon || null,
      totalAmount: Math.max(0, Number((subtotal - totalDiscount).toFixed(2))),
      paymentGateway: "Demo Checkout (SSLCommerz Pending)",
      paymentStatus: "paid",
      orderStatus: "completed",
      createdAt: new Date(),
    };
    const result = await orders.insertOne(orderDoc);
    await Promise.all(orderItems.map((i) => products.updateOne({ _id: new ObjectId(i.productId) }, { $inc: { totalSales: 1 } })));
    res.status(201).json({ success: true, message: "Order placed.", data: { ...orderDoc, _id: result.insertedId } });
  } catch (err) { next(err); }
});

app.get("/api/orders/my", verifyToken, verifyBuyer, async (req, res, next) => {
  try {
    const { orders } = getCollections();
    const items = await orders.find({ buyerId: req.user.id }).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, data: items });
  } catch (err) { next(err); }
});

app.get("/api/orders/download/:productId", verifyToken, verifyBuyer, async (req, res, next) => {
  try {
    const { productId } = req.params;
    if (!ObjectId.isValid(productId)) return res.status(400).json({ success: false, message: "Invalid product ID." });
    const { orders, products } = getCollections();
    const paidOrder = await orders.findOne({
      buyerId: req.user.id,
      paymentStatus: "paid",
      "items.productId": productId,
    });
    if (!paidOrder) {
      return res.status(403).json({ success: false, message: "You must purchase this product before downloading." });
    }
    const product = await products.findOne({ _id: new ObjectId(productId) });
    if (!product) return res.status(404).json({ success: false, message: "Product not found." });

    const filename = product.fileStorageKey || `${product.slug || "pixelmart-asset"}.txt`;
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Type", "application/octet-stream");
    res.send(
      `PixelMart Verified Digital Asset\nProduct: ${product.name}\nOrder ID: ${paidOrder.orderId}\nBuyer: ${req.user.email}\nStorage Key: ${filename}\n`
    );
  } catch (err) { next(err); }
});

app.get("/api/orders/seller/sales", verifyToken, verifySeller, async (req, res, next) => {
  try {
    const { orders } = getCollections();
    const sellerOrders = await orders.find({ "items.sellerId": req.user.id, paymentStatus: "paid" }).sort({ createdAt: -1 }).toArray();
    const sales = [];
    for (const order of sellerOrders) {
      for (const item of order.items) {
        if (item.sellerId === req.user.id) {
          sales.push({
            orderId: order.orderId,
            productId: item.productId,
            productName: item.productName,
            purchaseDate: order.createdAt,
            quantity: item.quantity || 1,
            grossSale: item.price,
            commission: item.commission,
            netEarnings: item.netEarnings,
          });
        }
      }
    }
    res.json({ success: true, data: sales });
  } catch (err) { next(err); }
});

app.get("/api/orders/admin/all", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { orders } = getCollections();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const search = (req.query.search || "").trim();
    const status = (req.query.status || "").trim();
    const filter = {};
    if (search) {
      filter.$or = [
        { orderId: { $regex: search, $options: "i" } },
        { buyerEmail: { $regex: search, $options: "i" } },
        { transactionId: { $regex: search, $options: "i" } },
      ];
    }
    if (status && status !== "all") filter.orderStatus = status;

    const totalCount = await orders.countDocuments(filter);
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const items = await orders.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray();
    res.json({ success: true, data: items, pagination: { totalCount, currentPage: page, totalPages, pageSize: limit } });
  } catch (err) { next(err); }
});

// --- Reviews ---
app.get("/api/reviews/featured", async (req, res, next) => {
  try {
    const { reviews } = getCollections();
    const list = await reviews.find({}).sort({ rating: -1, createdAt: -1 }).limit(30).toArray();
    res.json({ success: true, data: list });
  } catch (err) { next(err); }
});

app.get("/api/reviews/product/:productId", async (req, res, next) => {
  try {
    const { reviews } = getCollections();
    const list = await reviews.find({ productId: req.params.productId }).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, data: list });
  } catch (err) { next(err); }
});

app.post("/api/reviews", verifyToken, verifyBuyer, async (req, res, next) => {
  try {
    const { productId, rating, comment } = req.body;
    if (!productId || !ObjectId.isValid(productId) || !comment?.trim()) {
      return res.status(400).json({ success: false, message: "Valid productId and comment required." });
    }
    const { products, orders, reviews } = getCollections();
    const product = await products.findOne({ _id: new ObjectId(productId) });
    if (!product) return res.status(404).json({ success: false, message: "Product not found." });
    if (product.sellerId === req.user.id) return res.status(403).json({ success: false, message: "Sellers cannot review their own products." });
    const purchased = await orders.findOne({ buyerId: req.user.id, paymentStatus: "paid", "items.productId": productId });
    if (!purchased) return res.status(403).json({ success: false, message: "Only verified purchasers can review." });
    const doc = {
      productId,
      productName: product.name,
      sellerId: product.sellerId,
      buyerId: req.user.id,
      buyerName: req.user.name,
      rating: Number(rating),
      comment: comment.trim(),
      createdAt: new Date(),
    };
    const result = await reviews.insertOne(doc);
    res.status(201).json({ success: true, message: "Review submitted.", data: { ...doc, _id: result.insertedId } });
  } catch (err) { next(err); }
});

app.get("/api/reviews/my", verifyToken, verifyBuyer, async (req, res, next) => {
  try {
    const { reviews } = getCollections();
    const list = await reviews.find({ buyerId: req.user.id }).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, data: list });
  } catch (err) { next(err); }
});

app.get("/api/reviews/seller/my", verifyToken, verifySeller, async (req, res, next) => {
  try {
    const { reviews } = getCollections();
    const list = await reviews.find({ sellerId: req.user.id }).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, data: list });
  } catch (err) { next(err); }
});

app.get("/api/reviews/admin/all", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { reviews } = getCollections();
    const list = await reviews.find({}).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, data: list });
  } catch (err) { next(err); }
});

app.patch("/api/reviews/:id", verifyToken, verifyBuyer, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { rating, comment } = req.body;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid review ID." });
    const numRating = Number(rating);
    if (Number.isNaN(numRating) || numRating < 1 || numRating > 5) {
      return res.status(400).json({ success: false, message: "Rating must be between 1 and 5." });
    }
    if (!comment || !String(comment).trim()) {
      return res.status(400).json({ success: false, message: "Review comment is required." });
    }
    const { reviews } = getCollections();
    const existing = await reviews.findOne({ _id: new ObjectId(id) });
    if (!existing) return res.status(404).json({ success: false, message: "Review not found." });
    if (existing.buyerId !== req.user.id) {
      return res.status(403).json({ success: false, message: "You can only edit your own reviews." });
    }
    await reviews.updateOne(
      { _id: new ObjectId(id) },
      { $set: { rating: numRating, comment: String(comment).trim(), updatedAt: new Date() } }
    );
    res.json({ success: true, message: "Review updated." });
  } catch (err) { next(err); }
});

app.delete("/api/reviews/:id", verifyToken, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid review ID." });
    const { reviews } = getCollections();
    const existing = await reviews.findOne({ _id: new ObjectId(id) });
    if (!existing) return res.status(404).json({ success: false, message: "Review not found." });
    if (existing.buyerId !== req.user.id && req.user.role !== "admin") return res.status(403).json({ success: false, message: "Forbidden." });
    await reviews.deleteOne({ _id: new ObjectId(id) });
    res.json({ success: true, message: "Review deleted." });
  } catch (err) { next(err); }
});

// --- Seller Applications ---
app.post("/api/seller-applications", verifyToken, async (req, res, next) => {
  try {
    const { storeName, storeDescription, portfolioUrl, specialty } = req.body;
    if (!storeName?.trim() || !storeDescription?.trim()) return res.status(400).json({ success: false, message: "Store Name and Description required." });
    const { sellerApplications } = getCollections();
    const doc = {
      userId: req.user.id,
      userName: req.user.name,
      userEmail: req.user.email,
      storeName: storeName.trim(),
      storeDescription: storeDescription.trim(),
      portfolioUrl: (portfolioUrl || "").trim(),
      specialty: (specialty || "").trim(),
      status: "pending",
      rejectionReason: "",
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await sellerApplications.updateOne({ userId: req.user.id }, { $set: doc }, { upsert: true });
    res.status(201).json({ success: true, message: "Seller application submitted.", data: doc });
  } catch (err) { next(err); }
});

app.get("/api/seller-applications/me", verifyToken, async (req, res, next) => {
  try {
    const { sellerApplications } = getCollections();
    const appDoc = await sellerApplications.findOne({ userId: req.user.id });
    res.json({ success: true, data: appDoc || null });
  } catch (err) { next(err); }
});

app.get("/api/seller-applications", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { sellerApplications } = getCollections();
    const list = await sellerApplications.find({}).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, data: list });
  } catch (err) { next(err); }
});

app.patch("/api/seller-applications/:id/review", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status, rejectionReason } = req.body;
    if (!ObjectId.isValid(id) || !["approved", "rejected"].includes(status)) return res.status(400).json({ success: false, message: "Invalid request." });
    const { sellerApplications, users } = getCollections();
    const appDoc = await sellerApplications.findOne({ _id: new ObjectId(id) });
    if (!appDoc) return res.status(404).json({ success: false, message: "Application not found." });
    await sellerApplications.updateOne({ _id: new ObjectId(id) }, { $set: { status, rejectionReason: rejectionReason || "", updatedAt: new Date() } });
    if (status === "approved") {
      const userQuery = ObjectId.isValid(appDoc.userId) ? { _id: new ObjectId(appDoc.userId) } : { id: appDoc.userId };
      await users.updateOne(userQuery, { $set: { role: "seller", storeName: appDoc.storeName, storeDescription: appDoc.storeDescription } });
    }
    res.json({ success: true, message: `Application ${status}.` });
  } catch (err) { next(err); }
});

// --- Dashboard Aggregations ---
app.get("/api/dashboard/buyer", verifyToken, verifyBuyer, async (req, res, next) => {
  try {
    const { orders, reviews } = getCollections();
    const orderStats = await orders.aggregate([
      { $match: { buyerId: req.user.id, paymentStatus: "paid" } },
      { $group: { _id: null, totalPurchases: { $sum: 1 }, totalSpent: { $sum: "$totalAmount" }, downloadableCount: { $sum: { $size: "$items" } } } },
    ]).toArray();
    const totalReviews = await reviews.countDocuments({ buyerId: req.user.id });
    const recentOrders = await orders.find({ buyerId: req.user.id }).sort({ createdAt: -1 }).limit(5).toArray();
    res.json({
      success: true,
      data: {
        totalPurchases: orderStats[0]?.totalPurchases || 0,
        totalSpent: Number((orderStats[0]?.totalSpent || 0).toFixed(2)),
        downloadableCount: orderStats[0]?.downloadableCount || 0,
        totalReviews,
        recentOrders,
      },
    });
  } catch (err) { next(err); }
});

app.get("/api/dashboard/seller", verifyToken, verifySeller, async (req, res, next) => {
  try {
    const { products, orders } = getCollections();
    const productStats = await products.aggregate([{ $match: { sellerId: req.user.id } }, { $group: { _id: "$status", count: { $sum: 1 } } }]).toArray();
    const counts = { total: 0, approved: 0, pending: 0, rejected: 0 };
    for (const r of productStats) { counts.total += r.count; if (r._id in counts) counts[r._id] = r.count; }
    const salesStats = await orders.aggregate([
      { $match: { "items.sellerId": req.user.id, paymentStatus: "paid" } },
      { $unwind: "$items" },
      { $match: { "items.sellerId": req.user.id } },
      { $group: { _id: null, totalSales: { $sum: "$items.quantity" }, grossSales: { $sum: "$items.price" }, platformCommission: { $sum: "$items.commission" }, netEarnings: { $sum: "$items.netEarnings" } } },
    ]).toArray();
    const monthlySales = await orders.aggregate([
      { $match: { "items.sellerId": req.user.id, paymentStatus: "paid" } },
      { $unwind: "$items" },
      { $match: { "items.sellerId": req.user.id } },
      { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } }, sales: { $sum: "$items.quantity" }, earnings: { $sum: "$items.netEarnings" } } },
      { $sort: { _id: 1 } },
    ]).toArray();
    res.json({
      success: true,
      data: {
        products: counts,
        totalSales: salesStats[0]?.totalSales || 0,
        grossSales: Number((salesStats[0]?.grossSales || 0).toFixed(2)),
        platformCommission: Number((salesStats[0]?.platformCommission || 0).toFixed(2)),
        netEarnings: Number((salesStats[0]?.netEarnings || 0).toFixed(2)),
        monthlySales: monthlySales.map((m) => ({ month: m._id, sales: m.sales, earnings: Number(m.earnings.toFixed(2)) })),
      },
    });
  } catch (err) { next(err); }
});

app.get("/api/dashboard/admin", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { users, products, orders } = getCollections();
    const [userCounts, productCounts, orderStats, monthlyRevenue, categoryDistribution, userRegistrations] = await Promise.all([
      users.aggregate([{ $group: { _id: "$role", count: { $sum: 1 } } }]).toArray(),
      products.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]).toArray(),
      orders.aggregate([{ $match: { paymentStatus: "paid" } }, { $group: { _id: null, totalOrders: { $sum: 1 }, grossRevenue: { $sum: "$totalAmount" } } }]).toArray(),
      orders.aggregate([{ $match: { paymentStatus: "paid" } }, { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } }, sales: { $sum: 1 }, revenue: { $sum: "$totalAmount" } } }, { $sort: { _id: 1 } }]).toArray(),
      products.aggregate([{ $group: { _id: "$category", count: { $sum: 1 } } }, { $sort: { count: -1 } }]).toArray(),
      users.aggregate([{ $match: { createdAt: { $exists: true } } }, { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } }, count: { $sum: 1 } } }, { $sort: { _id: 1 } }]).toArray(),
    ]);
    const rolesMap = { buyer: 0, seller: 0, admin: 0 };
    let totalUsers = 0;
    for (const r of userCounts) { totalUsers += r.count; if (r._id in rolesMap) rolesMap[r._id] = r.count; }
    const prodMap = { pending: 0, approved: 0, rejected: 0, archived: 0 };
    let totalProducts = 0;
    for (const p of productCounts) { totalProducts += p.count; if (p._id in prodMap) prodMap[p._id] = p.count; }
    res.json({
      success: true,
      data: {
        totalUsers,
        totalSellers: rolesMap.seller,
        totalBuyers: rolesMap.buyer,
        totalProducts,
        pendingApprovals: prodMap.pending,
        totalOrders: orderStats[0]?.totalOrders || 0,
        grossRevenue: Number((orderStats[0]?.grossRevenue || 0).toFixed(2)),
        monthlyRevenue: monthlyRevenue.map((m) => ({ month: m._id, sales: m.sales, revenue: Number(m.revenue.toFixed(2)) })),
        categoryDistribution: categoryDistribution.map((c) => ({ name: c._id || "Other", value: c.count })),
        userRegistrations: userRegistrations.map((u) => ({ month: u._id, users: u.count })),
      },
    });
  } catch (err) { next(err); }
});

// --- AI Recommendations ---
app.post("/api/ai/recommend", async (req, res, next) => {
  try {
    const query = (req.body.query || "").trim();
    if (!query) return res.status(400).json({ success: false, message: "Please enter a query." });
    const { products } = getCollections();
    const terms = query.toLowerCase().split(/\s+/).filter((t) => t.length >= 2);
    const regexList = terms.map((t) => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));
    const matchFilter = regexList.length
      ? {
          status: "approved",
          $or: [
            { name: { $in: regexList } },
            { category: { $in: regexList } },
            { shortDescription: { $in: regexList } },
            { fileType: { $in: regexList } },
            { tags: { $in: regexList } },
          ],
        }
      : { status: "approved" };

    let allApproved = await products.find(matchFilter).limit(20).toArray();
    if (allApproved.length === 0) {
      allApproved = await products.find({ status: "approved" }).sort({ totalSales: -1 }).limit(12).toArray();
    }
    if (GEMINI_API_KEY) {
      try {
        const catalogText = allApproved.map((p) => `ID:${p._id} | Name:${p.name} | Category:${p.category} | Desc:${p.shortDescription}`).join("\n");
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${GEMINI_API_KEY}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: `Recommend up to 4 products for "${query}" from:\n${catalogText}\nReturn JSON: {"summary":"...","ids":["..."]}` }] }],
            generationConfig: { responseMimeType: "application/json" },
          }),
        });
        if (response.ok) {
          const data = await response.json();
          const parsed = JSON.parse(data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}");
          const idSet = new Set(parsed.ids || []);
          const matched = allApproved.filter((p) => idSet.has(String(p._id)));
          if (matched.length > 0) return res.json({ success: true, summary: parsed.summary, recommendations: matched.slice(0, 4) });
        }
      } catch {}
    }
    const scored = allApproved.map((p) => {
      const hay = `${p.name} ${p.category} ${p.shortDescription} ${(p.tags || []).join(" ")}`.toLowerCase();
      let score = 0;
      for (const t of terms) if (hay.includes(t)) score += 2;
      return { p, score };
    }).sort((a, b) => b.score - a.score);
    res.json({ success: true, summary: `Top recommended products for "${query}"`, recommendations: scored.slice(0, 4).map((s) => s.p) });
  } catch (err) { next(err); }
});

// --- Hero Slides ---
app.get("/api/slides", async (req, res, next) => {
  try {
    const list = await db.collection("slides").find({}).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, data: list });
  } catch (err) { next(err); }
});

app.post("/api/slides", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { category, title, subtitle, image } = req.body;
    if (!title?.trim() || !image?.trim()) {
      return res.status(400).json({ success: false, message: "Title and image URL are required." });
    }
    const doc = {
      category: (category || "Featured").trim(),
      title: title.trim(),
      subtitle: (subtitle || "").trim(),
      image: image.trim(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const result = await db.collection("slides").insertOne(doc);
    res.status(201).json({ success: true, data: { ...doc, _id: result.insertedId } });
  } catch (err) { next(err); }
});

app.patch("/api/slides/:id", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid slide ID." });
    const updates = { updatedAt: new Date() };
    if (req.body.category !== undefined) updates.category = String(req.body.category).trim();
    if (req.body.title !== undefined) updates.title = String(req.body.title).trim();
    if (req.body.subtitle !== undefined) updates.subtitle = String(req.body.subtitle).trim();
    if (req.body.image !== undefined) updates.image = String(req.body.image).trim();
    await db.collection("slides").updateOne({ _id: new ObjectId(id) }, { $set: updates });
    res.json({ success: true, message: "Slide updated." });
  } catch (err) { next(err); }
});

app.delete("/api/slides/:id", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid slide ID." });
    await db.collection("slides").deleteOne({ _id: new ObjectId(id) });
    res.json({ success: true, message: "Slide deleted." });
  } catch (err) { next(err); }
});

// --- Footer / Site Settings ---
app.get("/api/settings/footer", async (req, res, next) => {
  try {
    const doc = await db.collection("settings").findOne({ key: "footer" });
    res.json({ success: true, data: doc || null });
  } catch (err) { next(err); }
});

app.patch("/api/settings/footer", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { description, email, creatorEmail, supportHours, location, xUrl, githubUrl, copyright } = req.body;
    const updates = {
      key: "footer",
      description: String(description || "").trim(),
      email: String(email || "").trim(),
      creatorEmail: String(creatorEmail || "").trim(),
      supportHours: String(supportHours || "").trim(),
      location: String(location || "").trim(),
      xUrl: String(xUrl || "").trim(),
      githubUrl: String(githubUrl || "").trim(),
      copyright: String(copyright || "").trim(),
      updatedAt: new Date(),
    };
    await db.collection("settings").updateOne({ key: "footer" }, { $set: updates }, { upsert: true });
    res.json({ success: true, message: "Footer settings updated.", data: updates });
  } catch (err) { next(err); }
});

// --- Contact Messages ---
app.post("/api/contacts", async (req, res, next) => {
  try {
    const { firstName, lastName, email, topic, message } = req.body;
    if (!firstName?.trim() || !email?.trim() || !message?.trim()) {
      return res.status(400).json({ success: false, message: "Name, email, and message are required." });
    }
    const doc = {
      firstName: firstName.trim(),
      lastName: (lastName || "").trim(),
      email: email.trim(),
      topic: (topic || "General Support").trim(),
      message: message.trim(),
      createdAt: new Date(),
    };
    const result = await db.collection("contacts").insertOne(doc);
    res.status(201).json({ success: true, message: "Message sent!", data: { ...doc, _id: result.insertedId } });
  } catch (err) { next(err); }
});

app.get("/api/contacts", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const list = await db.collection("contacts").find({}).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, data: list });
  } catch (err) { next(err); }
});

app.patch("/api/contacts/:id", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    if (!ObjectId.isValid(id) || !["unread", "read", "replied"].includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid message ID or status." });
    }
    await db.collection("contacts").updateOne({ _id: new ObjectId(id) }, { $set: { status, updatedAt: new Date() } });
    res.json({ success: true, message: `Message marked as ${status}.` });
  } catch (err) { next(err); }
});

app.delete("/api/contacts/:id", verifyToken, verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid message ID." });
    await db.collection("contacts").deleteOne({ _id: new ObjectId(id) });
    res.json({ success: true, message: "Message deleted." });
  } catch (err) { next(err); }
});

// --- Coupons (Admin & Seller) ---
app.get("/api/coupons", verifyToken, verifySeller, async (req, res, next) => {
  try {
    const filter = req.user.role === "admin" ? {} : { sellerId: req.user.id };
    const list = await db.collection("coupons").find(filter).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, data: list });
  } catch (err) { next(err); }
});

app.post("/api/coupons", verifyToken, verifySeller, async (req, res, next) => {
  try {
    const { code, discountPercent, expiresAt, usageLimit } = req.body;
    const cleanCode = String(code || "").trim().toUpperCase();
    const pct = Number(discountPercent);
    if (!cleanCode || Number.isNaN(pct) || pct < 1 || pct > 90) {
      return res.status(400).json({ success: false, message: "Valid coupon code and discount (1-90%) required." });
    }
    const dup = await db.collection("coupons").findOne({ code: cleanCode });
    if (dup) return res.status(409).json({ success: false, message: "Coupon code already exists." });
    const doc = {
      code: cleanCode,
      discountPercent: pct,
      expiresAt: expiresAt ? new Date(expiresAt) : null,
      usageLimit: usageLimit ? Number(usageLimit) : null,
      usedCount: 0,
      sellerId: req.user.role === "admin" ? null : req.user.id,
      createdBy: req.user.name,
      isActive: true,
      createdAt: new Date(),
    };
    const result = await db.collection("coupons").insertOne(doc);
    res.status(201).json({ success: true, message: "Coupon created.", data: { ...doc, _id: result.insertedId } });
  } catch (err) { next(err); }
});

app.delete("/api/coupons/:id", verifyToken, verifySeller, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid coupon ID." });
    const existing = await db.collection("coupons").findOne({ _id: new ObjectId(id) });
    if (!existing) return res.status(404).json({ success: false, message: "Coupon not found." });
    if (req.user.role !== "admin" && existing.sellerId !== req.user.id) {
      return res.status(403).json({ success: false, message: "Forbidden." });
    }
    await db.collection("coupons").deleteOne({ _id: new ObjectId(id) });
    res.json({ success: true, message: "Coupon deleted." });
  } catch (err) { next(err); }
});

app.post("/api/coupons/validate", async (req, res, next) => {
  try {
    const cleanCode = String(req.body.code || "").trim().toUpperCase();
    if (cleanCode === "PIXEL10") return res.json({ success: true, discountPercent: 10 });
    if (cleanCode === "WELCOME20") return res.json({ success: true, discountPercent: 20 });
    const c = await db.collection("coupons").findOne({ code: cleanCode, isActive: true });
    if (!c) return res.status(404).json({ success: false, message: "Invalid coupon code." });
    if (c.expiresAt && new Date(c.expiresAt) < new Date()) return res.status(400).json({ success: false, message: "Coupon expired." });
    if (c.usageLimit && c.usedCount >= c.usageLimit) return res.status(400).json({ success: false, message: "Coupon usage limit reached." });
    res.json({ success: true, discountPercent: c.discountPercent });
  } catch (err) { next(err); }
});

app.use((req, res) => res.status(404).json({ success: false, message: `Route not found: ${req.method} ${req.originalUrl}` }));
app.use((err, req, res, next) => {
  console.error("Server Error:", err);
  res.status(err.statusCode || 500).json({ success: false, message: err.message || "Internal server error" });
});

if (require.main === module) {
  connectDB().then(() => {
    app.listen(PORT, () => console.log(`PixelMart Server listening on http://localhost:${PORT}`));
  }).catch((err) => {
    console.error("Failed to start server:", err);
    process.exit(1);
  });
}

module.exports = app;
