const { ObjectId } = require("mongodb");
const { getCollections } = require("../../config/db");

async function submitApplication(req, res, next) {
  try {
    const { storeName, storeDescription, portfolioUrl, specialty } = req.body;
    if (!storeName || !storeName.trim() || !storeDescription || !storeDescription.trim()) {
      return res.status(400).json({
        success: false,
        message: "Store Name and Store Description are required.",
      });
    }

    if (req.user.role === "seller" || req.user.role === "admin") {
      return res.status(400).json({
        success: false,
        message: "You already have seller or admin privileges.",
      });
    }

    const { sellerApplications } = getCollections();
    const existing = await sellerApplications.findOne({ userId: req.user.id });

    if (existing && existing.status === "pending") {
      return res.status(400).json({
        success: false,
        message: "You already have a pending seller application.",
      });
    }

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
      updatedAt: new Date(),
    };

    if (existing) {
      await sellerApplications.updateOne({ _id: existing._id }, { $set: doc });
      return res.json({ success: true, message: "Seller application re-submitted.", data: doc });
    }

    doc.createdAt = new Date();
    const result = await sellerApplications.insertOne(doc);
    res.status(201).json({
      success: true,
      message: "Seller application submitted successfully.",
      data: { ...doc, _id: result.insertedId },
    });
  } catch (err) {
    next(err);
  }
}

async function getMyApplication(req, res, next) {
  try {
    const { sellerApplications } = getCollections();
    const app = await sellerApplications.findOne({ userId: req.user.id });
    res.json({ success: true, data: app || null });
  } catch (err) {
    next(err);
  }
}

async function listApplicationsAdmin(req, res, next) {
  try {
    const { sellerApplications } = getCollections();
    const status = (req.query.status || "").trim();
    const filter = {};
    if (status && ["pending", "approved", "rejected"].includes(status)) {
      filter.status = status;
    }
    const list = await sellerApplications.find(filter).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, data: list });
  } catch (err) {
    next(err);
  }
}

async function reviewApplicationAdmin(req, res, next) {
  try {
    const { id } = req.params;
    const { status, rejectionReason } = req.body;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid application ID." });
    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).json({ success: false, message: "Status must be approved or rejected." });
    }
    if (status === "rejected" && (!rejectionReason || !rejectionReason.trim())) {
      return res.status(400).json({ success: false, message: "Rejection reason is required." });
    }

    const { sellerApplications, users } = getCollections();
    const app = await sellerApplications.findOne({ _id: new ObjectId(id) });
    if (!app) return res.status(404).json({ success: false, message: "Application not found." });

    await sellerApplications.updateOne(
      { _id: new ObjectId(id) },
      {
        $set: {
          status,
          rejectionReason: status === "rejected" ? rejectionReason.trim() : "",
          reviewedBy: req.user.id,
          reviewedAt: new Date(),
          updatedAt: new Date(),
        },
      }
    );

    if (status === "approved") {
      const userQuery = ObjectId.isValid(app.userId)
        ? { _id: new ObjectId(app.userId) }
        : { id: app.userId };
      await users.updateOne(userQuery, {
        $set: {
          role: "seller",
          storeName: app.storeName,
          storeDescription: app.storeDescription,
          updatedAt: new Date(),
        },
      });
    }

    res.json({ success: true, message: `Seller application ${status}.` });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  submitApplication,
  getMyApplication,
  listApplicationsAdmin,
  reviewApplicationAdmin,
};
