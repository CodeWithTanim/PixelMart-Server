const { ObjectId } = require("mongodb");
const { getCollections } = require("../../config/db");

async function getCategories(req, res, next) {
  try {
    const { categories } = getCollections();
    const list = await categories.find({ isActive: { $ne: false } }).sort({ name: 1 }).toArray();
    res.json({ success: true, data: list });
  } catch (err) {
    next(err);
  }
}

async function createCategory(req, res, next) {
  try {
    const { name, slug, description, icon } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: "Category name is required." });
    }
    const { categories } = getCollections();
    const finalSlug = (slug || name).toLowerCase().trim().replace(/[^a-z0-9]+/g, "-");
    const exists = await categories.findOne({ slug: finalSlug });
    if (exists) {
      return res.status(409).json({ success: false, message: "Category already exists." });
    }
    const doc = {
      name: name.trim(),
      slug: finalSlug,
      description: description || "",
      icon: icon || "Layers",
      isActive: true,
      createdAt: new Date(),
    };
    const result = await categories.insertOne(doc);
    res.status(201).json({ success: true, data: { ...doc, _id: result.insertedId } });
  } catch (err) {
    next(err);
  }
}

async function deleteCategory(req, res, next) {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ success: false, message: "Invalid category ID." });
    const { categories } = getCollections();
    await categories.deleteOne({ _id: new ObjectId(id) });
    res.json({ success: true, message: "Category deleted." });
  } catch (err) {
    next(err);
  }
}

module.exports = { getCategories, createCategory, deleteCategory };
