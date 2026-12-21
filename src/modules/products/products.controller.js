const { ObjectId } = require("mongodb");
const { getCollections } = require("../../config/db");

async function getPublicProducts(req, res, next) {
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

    if (category && category !== "all") {
      filter.category = { $regex: `^${category}$`, $options: "i" };
    }

    if (fileType && fileType !== "all") {
      filter.fileType = { $regex: `^${fileType}$`, $options: "i" };
    }

    if (!Number.isNaN(minPrice) || !Number.isNaN(maxPrice)) {
      filter.price = {};
      if (!Number.isNaN(minPrice)) filter.price.$gte = minPrice;
      if (!Number.isNaN(maxPrice)) filter.price.$lte = maxPrice;
    }

    if (!Number.isNaN(minRating) && minRating > 0) {
      filter.averageRating = { $gte: minRating };
    }

    let sortStage = { createdAt: -1 };
    if (sort === "price_asc") sortStage = { price: 1 };
    else if (sort === "price_desc") sortStage = { price: -1 };
    else if (sort === "best_selling") sortStage = { totalSales: -1, averageRating: -1 };
    else if (sort === "newest") sortStage = { createdAt: -1 };

    const totalCount = await products.countDocuments(filter);
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const items = await products
      .find(filter, { projection: { fileStorageKey: 0 } })
      .sort(sortStage)
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray();

    res.json({
      success: true,
      data: items,
      pagination: {
        totalCount,
        currentPage: page,
        totalPages,
        pageSize: limit,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function getFeaturedProducts(req, res, next) {
  try {
    const { products } = getCollections();
    const items = await products
      .find({ status: "approved" }, { projection: { fileStorageKey: 0 } })
      .sort({ isFeatured: -1, averageRating: -1, createdAt: -1 })
      .limit(6)
      .toArray();
    res.json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
}

async function getTrendingProducts(req, res, next) {
  try {
    const { products } = getCollections();
    const items = await products
      .find({ status: "approved" }, { projection: { fileStorageKey: 0 } })
      .sort({ totalSales: -1, averageRating: -1 })
      .limit(6)
      .toArray();
    res.json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
}

async function compareProducts(req, res, next) {
  try {
    const rawIds = (req.query.ids || "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 3);
    const validIds = rawIds.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
    if (validIds.length === 0) return res.json({ success: true, data: [] });

    const { products } = getCollections();
    const items = await products
      .find({ _id: { $in: validIds }, status: "approved" }, { projection: { fileStorageKey: 0 } })
      .toArray();
    res.json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
}

async function getProductById(req, res, next) {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid product ID." });

    const { products } = getCollections();
    const product = await products.findOne({ _id: new ObjectId(id) }, { projection: { fileStorageKey: 0 } });
    if (!product) return res.status(404).json({ success: false, message: "Product not found." });

    const isOwner = req.user && req.user.id === product.sellerId;
    const isAdmin = req.user && req.user.role === "admin";
    if (product.status !== "approved" && !isOwner && !isAdmin) {
      return res.status(404).json({ success: false, message: "Product not available." });
    }

    res.json({ success: true, data: product });
  } catch (err) {
    next(err);
  }
}

async function getMyProducts(req, res, next) {
  try {
    const { products } = getCollections();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const filter = { sellerId: req.user.id };

    const totalCount = await products.countDocuments(filter);
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const items = await products
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray();

    res.json({
      success: true,
      data: items,
      pagination: { totalCount, currentPage: page, totalPages, pageSize: limit },
    });
  } catch (err) {
    next(err);
  }
}

async function createProduct(req, res, next) {
  try {
    const {
      name,
      category,
      shortDescription,
      fullDescription,
      thumbnail,
      previewImages,
      fileStorageKey,
      price,
      discountPrice,
      tags,
      fileType,
      fileSize,
    } = req.body;

    if (!name || !category || !shortDescription || !fullDescription || !thumbnail || !fileType || !fileSize) {
      return res.status(400).json({ success: false, message: "All required product fields must be provided." });
    }

    const numericPrice = Number(price);
    if (Number.isNaN(numericPrice) || numericPrice < 0) {
      return res.status(400).json({ success: false, message: "Valid regular price is required." });
    }

    const numericDiscount = discountPrice !== undefined && discountPrice !== "" && discountPrice !== null
      ? Number(discountPrice)
      : null;

    if (numericDiscount !== null && (Number.isNaN(numericDiscount) || numericDiscount < 0 || numericDiscount >= numericPrice)) {
      return res.status(400).json({ success: false, message: "Discount price must be less than regular price." });
    }

    const { products } = getCollections();
    const doc = {
      name: name.trim(),
      category: category.trim(),
      shortDescription: shortDescription.trim(),
      fullDescription: fullDescription.trim(),
      thumbnail: thumbnail.trim(),
      previewImages: Array.isArray(previewImages) ? previewImages.filter(Boolean) : [],
      fileStorageKey: (fileStorageKey || `pm_asset_${Date.now()}`).trim(),
      price: numericPrice,
      discountPrice: numericDiscount,
      tags: Array.isArray(tags)
        ? tags.map((t) => String(t).trim()).filter(Boolean)
        : String(tags || "").split(",").map((t) => t.trim()).filter(Boolean),
      fileType: fileType.trim(),
      fileSize: fileSize.trim(),
      sellerId: req.user.id,
      sellerName: req.user.name,
      status: "pending",
      rejectionReason: "",
      totalSales: 0,
      averageRating: 0,
      reviewCount: 0,
      isFeatured: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await products.insertOne(doc);
    res.status(201).json({
      success: true,
      message: "Product submitted for Admin approval.",
      data: { ...doc, _id: result.insertedId },
    });
  } catch (err) {
    next(err);
  }
}

async function updateProduct(req, res, next) {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid product ID." });

    const { products } = getCollections();
    const existing = await products.findOne({ _id: new ObjectId(id) });
    if (!existing) return res.status(404).json({ success: false, message: "Product not found." });

    if (existing.sellerId !== req.user.id && req.user.role !== "admin") {
      return res.status(403).json({ success: false, message: "You can only update your own products." });
    }

    const allowed = [
      "name", "category", "shortDescription", "fullDescription",
      "thumbnail", "previewImages", "price", "discountPrice",
      "tags", "fileType", "fileSize", "fileStorageKey",
    ];
    const updates = { updatedAt: new Date() };
    let needsReapproval = false;

    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        updates[key] = req.body[key];
        if (["name", "fullDescription", "price", "fileStorageKey"].includes(key)) {
          needsReapproval = true;
        }
      }
    }

    if (needsReapproval && req.user.role !== "admin") {
      updates.status = "pending";
      updates.rejectionReason = "";
    }

    await products.updateOne({ _id: new ObjectId(id) }, { $set: updates });
    res.json({ success: true, message: "Product updated successfully." });
  } catch (err) {
    next(err);
  }
}

async function deleteProduct(req, res, next) {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid product ID." });

    const { products } = getCollections();
    const existing = await products.findOne({ _id: new ObjectId(id) });
    if (!existing) return res.status(404).json({ success: false, message: "Product not found." });

    if (existing.sellerId !== req.user.id && req.user.role !== "admin") {
      return res.status(403).json({ success: false, message: "You can only delete your own products." });
    }

    await products.updateOne({ _id: new ObjectId(id) }, { $set: { status: "archived", updatedAt: new Date() } });
    res.json({ success: true, message: "Product archived." });
  } catch (err) {
    next(err);
  }
}

async function listAllProductsAdmin(req, res, next) {
  try {
    const { products } = getCollections();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const status = (req.query.status || "").trim();
    const filter = {};
    if (status && ["pending", "approved", "rejected", "archived"].includes(status)) {
      filter.status = status;
    }

    const totalCount = await products.countDocuments(filter);
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const items = await products
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray();

    res.json({
      success: true,
      data: items,
      pagination: { totalCount, currentPage: page, totalPages, pageSize: limit },
    });
  } catch (err) {
    next(err);
  }
}

async function updateProductStatusAdmin(req, res, next) {
  try {
    const { id } = req.params;
    const { status, rejectionReason } = req.body;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid product ID." });
    if (!["approved", "rejected", "archived", "pending"].includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid status." });
    }
    if (status === "rejected" && (!rejectionReason || !rejectionReason.trim())) {
      return res.status(400).json({ success: false, message: "Rejection reason is required." });
    }

    const { products } = getCollections();
    await products.updateOne(
      { _id: new ObjectId(id) },
      {
        $set: {
          status,
          rejectionReason: status === "rejected" ? rejectionReason.trim() : "",
          updatedAt: new Date(),
        },
      }
    );
    res.json({ success: true, message: `Product status updated to ${status}.` });
  } catch (err) {
    next(err);
  }
}

async function hardDeleteProductAdmin(req, res, next) {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid product ID." });
    const { products } = getCollections();
    await products.deleteOne({ _id: new ObjectId(id) });
    res.json({ success: true, message: "Product permanently deleted." });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getPublicProducts,
  getFeaturedProducts,
  getTrendingProducts,
  compareProducts,
  getProductById,
  getMyProducts,
  createProduct,
  updateProduct,
  deleteProduct,
  listAllProductsAdmin,
  updateProductStatusAdmin,
  hardDeleteProductAdmin,
};
