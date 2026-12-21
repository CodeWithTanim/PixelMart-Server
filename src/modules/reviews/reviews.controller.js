const { ObjectId } = require("mongodb");
const { getCollections } = require("../../config/db");

async function recalculateProductRating(productId) {
  const { reviews, products } = getCollections();
  const stats = await reviews
    .aggregate([
      { $match: { productId: String(productId) } },
      { $group: { _id: "$productId", avgRating: { $avg: "$rating" }, count: { $sum: 1 } } },
    ])
    .toArray();

  const avgRating = stats.length > 0 ? Number(stats[0].avgRating.toFixed(1)) : 0;
  const reviewCount = stats.length > 0 ? stats[0].count : 0;

  if (ObjectId.isValid(productId)) {
    await products.updateOne(
      { _id: new ObjectId(productId) },
      { $set: { averageRating: avgRating, reviewCount } }
    );
  }
}

async function getFeaturedReviews(req, res, next) {
  try {
    const { reviews } = getCollections();
    const list = await reviews.find({}).sort({ rating: -1, createdAt: -1 }).limit(6).toArray();
    res.json({ success: true, data: list });
  } catch (err) {
    next(err);
  }
}

async function getProductReviews(req, res, next) {
  try {
    const { productId } = req.params;
    const { reviews } = getCollections();
    const list = await reviews.find({ productId }).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, data: list });
  } catch (err) {
    next(err);
  }
}

async function createReview(req, res, next) {
  try {
    const { productId, rating, comment } = req.body;
    if (!productId || !ObjectId.isValid(productId)) {
      return res.status(400).json({ success: false, message: "Valid productId is required." });
    }
    const numRating = Number(rating);
    if (Number.isNaN(numRating) || numRating < 1 || numRating > 5) {
      return res.status(400).json({ success: false, message: "Rating must be between 1 and 5." });
    }
    if (!comment || !comment.trim()) {
      return res.status(400).json({ success: false, message: "Review comment is required." });
    }

    const { products, orders, reviews } = getCollections();
    const product = await products.findOne({ _id: new ObjectId(productId) });
    if (!product) return res.status(404).json({ success: false, message: "Product not found." });

    if (product.sellerId === req.user.id) {
      return res.status(403).json({ success: false, message: "Sellers cannot review their own products." });
    }

    const purchased = await orders.findOne({
      buyerId: req.user.id,
      paymentStatus: "paid",
      "items.productId": productId,
    });
    if (!purchased) {
      return res.status(403).json({
        success: false,
        message: "Only verified purchasers can review this product.",
      });
    }

    const existing = await reviews.findOne({ buyerId: req.user.id, productId });
    if (existing) {
      return res.status(409).json({
        success: false,
        message: "You have already reviewed this product.",
      });
    }

    const doc = {
      productId,
      productName: product.name,
      sellerId: product.sellerId,
      buyerId: req.user.id,
      buyerName: req.user.name,
      buyerImage: req.user.image || "",
      rating: numRating,
      comment: comment.trim(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await reviews.insertOne(doc);
    await recalculateProductRating(productId);

    res.status(201).json({
      success: true,
      message: "Review submitted successfully.",
      data: { ...doc, _id: result.insertedId },
    });
  } catch (err) {
    next(err);
  }
}

async function getMyReviews(req, res, next) {
  try {
    const { reviews } = getCollections();
    const list = await reviews.find({ buyerId: req.user.id }).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, data: list });
  } catch (err) {
    next(err);
  }
}

async function getSellerReviews(req, res, next) {
  try {
    const { reviews } = getCollections();
    const list = await reviews.find({ sellerId: req.user.id }).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, data: list });
  } catch (err) {
    next(err);
  }
}

async function updateMyReview(req, res, next) {
  try {
    const { id } = req.params;
    const { rating, comment } = req.body;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid review ID." });

    const { reviews } = getCollections();
    const existing = await reviews.findOne({ _id: new ObjectId(id) });
    if (!existing) return res.status(404).json({ success: false, message: "Review not found." });
    if (existing.buyerId !== req.user.id) {
      return res.status(403).json({ success: false, message: "You can only edit your own reviews." });
    }

    const updates = { updatedAt: new Date() };
    if (rating !== undefined) updates.rating = Number(rating);
    if (comment !== undefined) updates.comment = String(comment).trim();

    await reviews.updateOne({ _id: new ObjectId(id) }, { $set: updates });
    await recalculateProductRating(existing.productId);
    res.json({ success: true, message: "Review updated." });
  } catch (err) {
    next(err);
  }
}

async function deleteReview(req, res, next) {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid review ID." });

    const { reviews } = getCollections();
    const existing = await reviews.findOne({ _id: new ObjectId(id) });
    if (!existing) return res.status(404).json({ success: false, message: "Review not found." });

    if (existing.buyerId !== req.user.id && req.user.role !== "admin") {
      return res.status(403).json({ success: false, message: "Permission denied." });
    }

    await reviews.deleteOne({ _id: new ObjectId(id) });
    await recalculateProductRating(existing.productId);
    res.json({ success: true, message: "Review deleted." });
  } catch (err) {
    next(err);
  }
}

async function listAllReviewsAdmin(req, res, next) {
  try {
    const { reviews } = getCollections();
    const list = await reviews.find({}).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, data: list });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getFeaturedReviews,
  getProductReviews,
  createReview,
  getMyReviews,
  getSellerReviews,
  updateMyReview,
  deleteReview,
  listAllReviewsAdmin,
};
