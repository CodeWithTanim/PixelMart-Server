const { getCollections } = require("../../config/db");

async function getBuyerOverview(req, res, next) {
  try {
    const { orders, reviews } = getCollections();
    const buyerId = req.user.id;

    const orderStats = await orders
      .aggregate([
        { $match: { buyerId, paymentStatus: "paid" } },
        {
          $group: {
            _id: null,
            totalPurchases: { $sum: 1 },
            totalSpent: { $sum: "$totalAmount" },
            downloadableCount: { $sum: { $size: "$items" } },
          },
        },
      ])
      .toArray();

    const totalReviews = await reviews.countDocuments({ buyerId });
    const recentOrders = await orders
      .find({ buyerId })
      .sort({ createdAt: -1 })
      .limit(5)
      .toArray();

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
  } catch (err) {
    next(err);
  }
}

async function getSellerOverview(req, res, next) {
  try {
    const { products, orders } = getCollections();
    const sellerId = req.user.id;

    const productStats = await products
      .aggregate([
        { $match: { sellerId } },
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
            avgRating: { $avg: "$averageRating" },
          },
        },
      ])
      .toArray();

    const counts = { total: 0, approved: 0, pending: 0, rejected: 0 };
    let ratingSum = 0;
    let ratingGroups = 0;
    for (const row of productStats) {
      counts.total += row.count;
      if (row._id in counts) counts[row._id] = row.count;
      if (row.avgRating > 0) {
        ratingSum += row.avgRating;
        ratingGroups += 1;
      }
    }

    const salesStats = await orders
      .aggregate([
        { $match: { "items.sellerId": sellerId, paymentStatus: "paid" } },
        { $unwind: "$items" },
        { $match: { "items.sellerId": sellerId } },
        {
          $group: {
            _id: null,
            totalSales: { $sum: "$items.quantity" },
            grossSales: { $sum: "$items.price" },
            platformCommission: { $sum: "$items.commission" },
            netEarnings: { $sum: "$items.netEarnings" },
          },
        },
      ])
      .toArray();

    const monthlySales = await orders
      .aggregate([
        { $match: { "items.sellerId": sellerId, paymentStatus: "paid" } },
        { $unwind: "$items" },
        { $match: { "items.sellerId": sellerId } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
            sales: { $sum: "$items.quantity" },
            earnings: { $sum: "$items.netEarnings" },
          },
        },
        { $sort: { _id: 1 } },
        { $limit: 12 },
      ])
      .toArray();

    const bestSellingProducts = await products
      .find({ sellerId, status: "approved" })
      .sort({ totalSales: -1 })
      .limit(5)
      .toArray();

    res.json({
      success: true,
      data: {
        products: counts,
        averageRating: ratingGroups > 0 ? Number((ratingSum / ratingGroups).toFixed(1)) : 0,
        totalSales: salesStats[0]?.totalSales || 0,
        grossSales: Number((salesStats[0]?.grossSales || 0).toFixed(2)),
        platformCommission: Number((salesStats[0]?.platformCommission || 0).toFixed(2)),
        netEarnings: Number((salesStats[0]?.netEarnings || 0).toFixed(2)),
        monthlySales: monthlySales.map((m) => ({
          month: m._id,
          sales: m.sales,
          earnings: Number(m.earnings.toFixed(2)),
        })),
        bestSellingProducts,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function getAdminOverview(req, res, next) {
  try {
    const { users, products, orders } = getCollections();

    const [userCounts, productCounts, orderStats, monthlyRevenue, categoryDistribution] = await Promise.all([
      users.aggregate([{ $group: { _id: "$role", count: { $sum: 1 } } }]).toArray(),
      products.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]).toArray(),
      orders
        .aggregate([
          { $match: { paymentStatus: "paid" } },
          {
            $group: {
              _id: null,
              totalOrders: { $sum: 1 },
              grossRevenue: { $sum: "$totalAmount" },
            },
          },
        ])
        .toArray(),
      orders
        .aggregate([
          { $match: { paymentStatus: "paid" } },
          {
            $group: {
              _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
              orders: { $sum: 1 },
              revenue: { $sum: "$totalAmount" },
            },
          },
          { $sort: { _id: 1 } },
          { $limit: 12 },
        ])
        .toArray(),
      products
        .aggregate([
          { $group: { _id: "$category", count: { $sum: 1 } } },
          { $sort: { count: -1 } },
        ])
        .toArray(),
    ]);

    const rolesMap = { buyer: 0, seller: 0, admin: 0 };
    let totalUsers = 0;
    for (const r of userCounts) {
      totalUsers += r.count;
      if (r._id in rolesMap) rolesMap[r._id] = r.count;
    }

    const prodMap = { pending: 0, approved: 0, rejected: 0, archived: 0 };
    let totalProducts = 0;
    for (const p of productCounts) {
      totalProducts += p.count;
      if (p._id in prodMap) prodMap[p._id] = p.count;
    }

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
        monthlyRevenue: monthlyRevenue.map((m) => ({
          month: m._id,
          orders: m.orders,
          revenue: Number(m.revenue.toFixed(2)),
        })),
        categoryDistribution: categoryDistribution.map((c) => ({
          name: c._id || "Uncategorized",
          value: c.count,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getBuyerOverview,
  getSellerOverview,
  getAdminOverview,
};
