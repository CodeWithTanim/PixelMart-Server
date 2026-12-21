const { ObjectId } = require("mongodb");
const { getCollections } = require("../../config/db");

async function getMe(req, res, next) {
  try {
    const { users } = getCollections();
    const user = await users.findOne(
      { _id: new ObjectId(req.user.id) },
      { projection: { password: 0 } }
    );
    if (!user) return res.status(404).json({ success: false, message: "User not found." });
    res.json({ success: true, data: user });
  } catch (err) {
    next(err);
  }
}

async function updateMe(req, res, next) {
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
    const updated = await users.findOne(
      { _id: new ObjectId(req.user.id) },
      { projection: { password: 0 } }
    );
    res.json({ success: true, message: "Profile updated successfully.", data: updated });
  } catch (err) {
    next(err);
  }
}

async function toggleWishlist(req, res, next) {
  try {
    const { productId } = req.params;
    if (!ObjectId.isValid(productId)) {
      return res.status(400).json({ success: false, message: "Invalid product ID." });
    }
    const { users, products } = getCollections();
    const product = await products.findOne({ _id: new ObjectId(productId), status: "approved" });
    if (!product) {
      return res.status(404).json({ success: false, message: "Approved product not found." });
    }

    const user = await users.findOne({ _id: new ObjectId(req.user.id) });
    const wishlist = Array.isArray(user?.wishlist) ? user.wishlist : [];
    const exists = wishlist.includes(productId);

    if (exists) {
      await users.updateOne(
        { _id: new ObjectId(req.user.id) },
        { $pull: { wishlist: productId } }
      );
    } else {
      await users.updateOne(
        { _id: new ObjectId(req.user.id) },
        { $addToSet: { wishlist: productId } }
      );
    }

    res.json({
      success: true,
      wishlisted: !exists,
      message: exists ? "Removed from wishlist." : "Added to wishlist.",
    });
  } catch (err) {
    next(err);
  }
}

async function getWishlist(req, res, next) {
  try {
    const { users, products } = getCollections();
    const user = await users.findOne({ _id: new ObjectId(req.user.id) });
    const ids = (user?.wishlist || []).filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
    if (ids.length === 0) return res.json({ success: true, data: [] });

    const items = await products.find({ _id: { $in: ids }, status: "approved" }).toArray();
    res.json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
}

async function getFeaturedCreators(req, res, next) {
  try {
    const { users } = getCollections();
    const creators = await users
      .aggregate([
        { $match: { role: "seller", status: { $ne: "blocked" } } },
        {
          $lookup: {
            from: "products",
            let: { sellerIdStr: { $toString: "$_id" } },
            pipeline: [
              { $match: { $expr: { $and: [{ $eq: ["$sellerId", "$$sellerIdStr"] }, { $eq: ["$status", "approved"] }] } } },
            ],
            as: "approvedProducts",
          },
        },
        {
          $project: {
            name: 1,
            image: 1,
            storeName: 1,
            bio: 1,
            isVerifiedSeller: 1,
            productCount: { $size: "$approvedProducts" },
          },
        },
        { $sort: { productCount: -1 } },
        { $limit: 6 },
      ])
      .toArray();

    res.json({ success: true, data: creators });
  } catch (err) {
    next(err);
  }
}

async function getCreatorById(req, res, next) {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid creator ID." });
    const { users, products } = getCollections();
    const creator = await users.findOne(
      { _id: new ObjectId(id), role: { $in: ["seller", "admin"] } },
      { projection: { name: 1, image: 1, storeName: 1, storeDescription: 1, bio: 1, isVerifiedSeller: 1, createdAt: 1 } }
    );
    if (!creator) return res.status(404).json({ success: false, message: "Creator not found." });

    const creatorProducts = await products.find({ sellerId: id, status: "approved" }).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, data: { creator, products: creatorProducts } });
  } catch (err) {
    next(err);
  }
}

async function listUsersAdmin(req, res, next) {
  try {
    const { users } = getCollections();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const search = (req.query.search || "").trim();
    const role = (req.query.role || "").trim();

    const filter = {};
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: "i" } },
        { email: { $regex: search, $options: "i" } },
      ];
    }
    if (role && ["buyer", "seller", "admin"].includes(role)) {
      filter.role = role;
    }

    const totalCount = await users.countDocuments(filter);
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const items = await users
      .find(filter, { projection: { password: 0 } })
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

async function updateUserRole(req, res, next) {
  try {
    const { id } = req.params;
    const { role } = req.body;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid user ID." });
    if (!["buyer", "seller", "admin"].includes(role)) {
      return res.status(400).json({ success: false, message: "Invalid role." });
    }

    const { users } = getCollections();
    const target = await users.findOne({ _id: new ObjectId(id) });
    if (!target) return res.status(404).json({ success: false, message: "User not found." });

    if (target.role === "admin" && role !== "admin") {
      const activeAdmins = await users.countDocuments({ role: "admin", status: { $ne: "blocked" } });
      if (activeAdmins <= 1) {
        return res.status(400).json({
          success: false,
          message: "Cannot demote the only active Admin account.",
        });
      }
    }

    await users.updateOne({ _id: new ObjectId(id) }, { $set: { role, updatedAt: new Date() } });
    res.json({ success: true, message: `User role updated to ${role}.` });
  } catch (err) {
    next(err);
  }
}

async function updateUserStatus(req, res, next) {
  try {
    const { id } = req.params;
    const { status } = req.body;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid user ID." });
    if (!["active", "blocked"].includes(status)) {
      return res.status(400).json({ success: false, message: "Status must be active or blocked." });
    }

    const { users } = getCollections();
    const target = await users.findOne({ _id: new ObjectId(id) });
    if (!target) return res.status(404).json({ success: false, message: "User not found." });

    if (target.role === "admin" && status === "blocked") {
      const activeAdmins = await users.countDocuments({ role: "admin", status: { $ne: "blocked" } });
      if (activeAdmins <= 1) {
        return res.status(400).json({
          success: false,
          message: "Cannot block the only active Admin account.",
        });
      }
    }

    await users.updateOne({ _id: new ObjectId(id) }, { $set: { status, updatedAt: new Date() } });
    res.json({ success: true, message: `User status updated to ${status}.` });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getMe,
  updateMe,
  toggleWishlist,
  getWishlist,
  getFeaturedCreators,
  getCreatorById,
  listUsersAdmin,
  updateUserRole,
  updateUserStatus,
};
