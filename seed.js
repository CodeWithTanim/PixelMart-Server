const { connectDB, getCollections } = require("./src/config/db");

async function seed() {
  await connectDB();
  const { categories, products, users, reviews } = getCollections();

  // 1. Seed Categories
  const categoryList = [
    { name: "Website Templates", slug: "website-templates", description: "Responsive HTML, Next.js, and React templates", icon: "Layout", isActive: true },
    { name: "UI Kits", slug: "ui-kits", description: "Figma & Tailwind UI component kits", icon: "Palette", isActive: true },
    { name: "Source Code", slug: "source-code", description: "Full-stack starter kits and SaaS boilerplates", icon: "Code2", isActive: true },
    { name: "Graphics & Illustrations", slug: "graphics-illustrations", description: "Vector packs, 3D icons, and illustrations", icon: "Sparkles", isActive: true },
    { name: "E-Books & Guides", slug: "e-books-guides", description: "Developer handbooks and design playbooks", icon: "BookOpen", isActive: true },
    { name: "Presentation Templates", slug: "presentation-templates", description: "Pitch decks and keynote slides", icon: "Presentation", isActive: true },
  ];

  for (const cat of categoryList) {
    await categories.updateOne(
      { slug: cat.slug },
      { $setOnInsert: { ...cat, createdAt: new Date() } },
      { upsert: true }
    );
  }

  // 2. Ensure demo seller exists
  const demoSellerEmail = "seller@pixelmart.dev";
  let demoSeller = await users.findOne({ email: demoSellerEmail });
  if (!demoSeller) {
    const res = await users.insertOne({
      name: "Amina Rahman",
      email: demoSellerEmail,
      role: "seller",
      status: "active",
      image: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200&h=200&fit=crop",
      storeName: "PixelCraft Studio",
      storeDescription: "Crafting high-conversion Next.js templates and modern UI systems.",
      isVerifiedSeller: true,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    demoSeller = { _id: res.insertedId, name: "Amina Rahman" };
  }

  const sellerId = String(demoSeller._id);

  // 3. Seed 8 Approved Digital Products
  const sampleProducts = [
    {
      name: "NovaSaaS - Next.js 15 & Tailwind SaaS Starter",
      category: "Website Templates",
      shortDescription: "Production-ready SaaS landing page and dashboard template built with Next.js App Router and Shadcn UI.",
      fullDescription: "NovaSaaS includes 18+ responsive pages, authentication layouts, pricing tables, dark mode support, and clean TypeScript components.",
      thumbnail: "https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=800&h=520&fit=crop",
      previewImages: [
        "https://images.unsplash.com/photo-1460925895917-afdab827c52f?w=800&h=520&fit=crop",
        "https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=800&h=520&fit=crop",
      ],
      fileStorageKey: "novasaas-nextjs-v1.zip",
      price: 49,
      discountPrice: 35,
      tags: ["nextjs", "saas", "tailwind", "typescript", "dashboard"],
      fileType: "ZIP",
      fileSize: "18.4 MB",
      totalSales: 142,
      averageRating: 4.9,
      reviewCount: 2,
      isFeatured: true,
    },
    {
      name: "AuraUI - 400+ Figma & React Design System",
      category: "UI Kits",
      shortDescription: "Comprehensive design system with auto-layout Figma components and matching React + Tailwind tokens.",
      fullDescription: "Built for product teams and indie hackers. Includes light/dark themes, accessible form controls, modals, and data tables.",
      thumbnail: "https://images.unsplash.com/photo-1561070791-2526d30994b5?w=800&h=520&fit=crop",
      previewImages: [],
      fileStorageKey: "auraui-design-system.fig",
      price: 39,
      discountPrice: 29,
      tags: ["figma", "ui-kit", "design-system", "react"],
      fileType: "FIG",
      fileSize: "42.0 MB",
      totalSales: 98,
      averageRating: 4.8,
      reviewCount: 1,
      isFeatured: true,
    },
    {
      name: "ShopFlow - Multi-Vendor E-Commerce API",
      category: "Source Code",
      shortDescription: "Modular Express.js + MongoDB backend boilerplate with RBAC, aggregation pipelines, and JWT auth.",
      fullDescription: "Save weeks of backend setup with pre-built user roles, order management, product filtering, and clean modular architecture.",
      thumbnail: "https://images.unsplash.com/photo-1555066931-4365d14bab8c?w=800&h=520&fit=crop",
      previewImages: [],
      fileStorageKey: "shopflow-express-api.zip",
      price: 59,
      discountPrice: null,
      tags: ["express", "mongodb", "nodejs", "api", "backend"],
      fileType: "ZIP",
      fileSize: "12.1 MB",
      totalSales: 76,
      averageRating: 4.7,
      reviewCount: 1,
      isFeatured: true,
    },
    {
      name: "Isometric 3D Tech Illustrations Pack",
      category: "Graphics & Illustrations",
      shortDescription: "60 crisp 3D isometric illustrations for cloud, AI, fintech, and developer landing pages.",
      fullDescription: "Delivered in high-resolution PNG and editable SVG formats with consistent lighting and modern color palettes.",
      thumbnail: "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=800&h=520&fit=crop",
      previewImages: [],
      fileStorageKey: "isometric-3d-pack.zip",
      price: 29,
      discountPrice: 19,
      tags: ["3d", "illustrations", "svg", "graphics"],
      fileType: "SVG",
      fileSize: "85.2 MB",
      totalSales: 210,
      averageRating: 4.9,
      reviewCount: 0,
      isFeatured: true,
    },
    {
      name: "Full-Stack TypeScript & Next.js Playbook",
      category: "E-Books & Guides",
      shortDescription: "A practical 180-page guide to building scalable web apps with Next.js, MongoDB, and Better Auth.",
      fullDescription: "Covers authentication patterns, database indexing, aggregation pipelines, and production deployment checklists.",
      thumbnail: "https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=800&h=520&fit=crop",
      previewImages: [],
      fileStorageKey: "fullstack-ts-playbook.pdf",
      price: 24,
      discountPrice: 15,
      tags: ["ebook", "typescript", "nextjs", "mongodb"],
      fileType: "PDF",
      fileSize: "9.5 MB",
      totalSales: 64,
      averageRating: 4.6,
      reviewCount: 0,
      isFeatured: true,
    },
    {
      name: "VenturePitch - Startup Investor Deck",
      category: "Presentation Templates",
      shortDescription: "35 minimalist slide layouts designed for Seed and Series A startup fundraising.",
      fullDescription: "Includes financial charts, team slides, market sizing graphics, and product roadmap timelines.",
      thumbnail: "https://images.unsplash.com/photo-1557804506-669a67965ba0?w=800&h=520&fit=crop",
      previewImages: [],
      fileStorageKey: "venturepitch-deck.pptx",
      price: 22,
      discountPrice: null,
      tags: ["pitch-deck", "presentation", "startup", "slides"],
      fileType: "PPTX",
      fileSize: "24.8 MB",
      totalSales: 53,
      averageRating: 4.5,
      reviewCount: 0,
      isFeatured: true,
    },
  ];

  for (const prod of sampleProducts) {
    await products.updateOne(
      { name: prod.name },
      {
        $setOnInsert: {
          ...prod,
          sellerId,
          sellerName: demoSeller.name,
          status: "approved",
          rejectionReason: "",
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      },
      { upsert: true }
    );
  }

  // 4. Seed 4 Customer Reviews if none exist
  const reviewCount = await reviews.countDocuments();
  if (reviewCount === 0) {
    const firstProd = await products.findOne({ name: sampleProducts[0].name });
    const secondProd = await products.findOne({ name: sampleProducts[1].name });
    const sampleReviews = [
      {
        productId: String(firstProd?._id || ""),
        productName: sampleProducts[0].name,
        sellerId,
        buyerId: "seed-buyer-1",
        buyerName: "Tariq Hasan",
        rating: 5,
        comment: "Cleanest Next.js starter I have purchased. Saved our team at least two weeks of UI setup.",
        createdAt: new Date(),
      },
      {
        productId: String(firstProd?._id || ""),
        productName: sampleProducts[0].name,
        sellerId,
        buyerId: "seed-buyer-2",
        buyerName: "Nadia Islam",
        rating: 5,
        comment: "Great documentation and responsive layout out of the box.",
        createdAt: new Date(),
      },
      {
        productId: String(secondProd?._id || ""),
        productName: sampleProducts[1].name,
        sellerId,
        buyerId: "seed-buyer-3",
        buyerName: "Rafiq Ahmed",
        rating: 5,
        comment: "The Figma tokens match Tailwind CSS variables perfectly. Worth every dollar.",
        createdAt: new Date(),
      },
      {
        productId: String(secondProd?._id || ""),
        productName: sampleProducts[1].name,
        sellerId,
        buyerId: "seed-buyer-4",
        buyerName: "Sara Karim",
        rating: 4,
        comment: "Very well organized component library with great dark mode contrast.",
        createdAt: new Date(),
      },
    ];
    await reviews.insertMany(sampleReviews);
  }

  console.log("Database seeded successfully!");
  process.exit(0);
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
