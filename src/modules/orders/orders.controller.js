const { ObjectId } = require("mongodb");
const { getCollections } = require("../../config/db");

async function createOrder(req, res, next) {
  try {
    const { items, couponCode } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: "Cart items are required." });
    }

    const { products, orders } = getCollections();
    const productIds = items
      .map((i) => i.productId)
      .filter((id) => ObjectId.isValid(id))
      .map((id) => new ObjectId(id));

    if (productIds.length === 0) {
      return res.status(400).json({ success: false, message: "No valid products in cart." });
    }

    const dbProducts = await products.find({ _id: { $in: productIds }, status: "approved" }).toArray();
    if (dbProducts.length === 0) {
      return res.status(404).json({ success: false, message: "No approved products found." });
    }

    let subtotal = 0;
    let productDiscount = 0;
    const orderItems = [];

    for (const prod of dbProducts) {
      const regular = Number(prod.price) || 0;
      const effective = prod.discountPrice != null && prod.discountPrice < regular ? Number(prod.discountPrice) : regular;
      subtotal += regular;
      productDiscount += regular - effective;

      const commission = Number((effective * 0.1).toFixed(2));
      const netEarnings = Number((effective * 0.9).toFixed(2));

      orderItems.push({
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
        commission,
        netEarnings,
      });
    }

    // Simple built-in coupon support (Optional 3)
    let couponDiscount = 0;
    const normalizedCoupon = (couponCode || "").trim().toUpperCase();
    if (normalizedCoupon === "PIXEL10") {
      couponDiscount = Number(((subtotal - productDiscount) * 0.1).toFixed(2));
    } else if (normalizedCoupon === "WELCOME20") {
      couponDiscount = Number(((subtotal - productDiscount) * 0.2).toFixed(2));
    }

    const totalDiscount = Number((productDiscount + couponDiscount).toFixed(2));
    const finalAmount = Math.max(0, Number((subtotal - totalDiscount).toFixed(2)));
    const orderId = `PM-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
    const transactionId = `TXN-${Date.now()}`;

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
      paymentGateway: "Demo Checkout (SSLCommerz Pending)",
      paymentStatus: "paid",
      orderStatus: "completed",
      validatedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await orders.insertOne(orderDoc);

    // Increment totalSales for each purchased product
    await Promise.all(
      orderItems.map((item) =>
        products.updateOne({ _id: new ObjectId(item.productId) }, { $inc: { totalSales: 1 } })
      )
    );

    res.status(201).json({
      success: true,
      message: "Order placed successfully.",
      data: { ...orderDoc, _id: result.insertedId },
    });
  } catch (err) {
    next(err);
  }
}

async function getMyOrders(req, res, next) {
  try {
    const { orders } = getCollections();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const filter = { buyerId: req.user.id };

    const totalCount = await orders.countDocuments(filter);
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const items = await orders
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

async function getSellerSales(req, res, next) {
  try {
    const { orders } = getCollections();
    const sellerOrders = await orders
      .find({ "items.sellerId": req.user.id, paymentStatus: "paid" })
      .sort({ createdAt: -1 })
      .toArray();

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
  } catch (err) {
    next(err);
  }
}

async function listAllOrdersAdmin(req, res, next) {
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
    if (status && status !== "all") {
      filter.orderStatus = status;
    }

    const totalCount = await orders.countDocuments(filter);
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const items = await orders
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

module.exports = {
  createOrder,
  getMyOrders,
  getSellerSales,
  listAllOrdersAdmin,
};
