const { getCollections } = require("../../config/db");
const env = require("../../config/env");

async function recommendProducts(req, res, next) {
  try {
    const query = (req.body.query || "").trim();
    if (!query) {
      return res.status(400).json({ success: false, message: "Please enter a query for AI recommendations." });
    }

    const { products } = getCollections();
    const allApproved = await products
      .find(
        { status: "approved" },
        { projection: { name: 1, category: 1, shortDescription: 1, price: 1, discountPrice: 1, thumbnail: 1, tags: 1, fileType: 1, averageRating: 1, sellerName: 1 } }
      )
      .limit(30)
      .toArray();

    if (allApproved.length === 0) {
      return res.json({
        success: true,
        summary: "No approved products are currently available in the marketplace.",
        recommendations: [],
      });
    }

    // Try Gemini API if GEMINI_API_KEY is configured
    if (env.GEMINI_API_KEY) {
      try {
        const catalogText = allApproved
          .map((p) => `ID:${p._id} | Name:${p.name} | Category:${p.category} | Tags:${(p.tags || []).join(",")} | Desc:${p.shortDescription}`)
          .join("\n");

        const prompt = `You are PixelMart's AI product assistant. Based on the user's request: "${query}", select up to 4 most relevant digital products from this catalog:\n${catalogText}\n\nRespond in JSON format: {"summary": "short helpful 1-2 sentence recommendation", "ids": ["id1", "id2"]}`;

        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${env.GEMINI_API_KEY}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { responseMimeType: "application/json" },
            }),
          }
        );

        if (response.ok) {
          const data = await response.json();
          const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
          const parsed = JSON.parse(text);
          const idSet = new Set(parsed.ids || []);
          const matched = allApproved.filter((p) => idSet.has(String(p._id)));

          if (matched.length > 0) {
            return res.json({
              success: true,
              summary: parsed.summary || "Here are the best matching digital assets for your needs.",
              recommendations: matched.slice(0, 4),
              poweredBy: "Gemini AI",
            });
          }
        }
      } catch (aiErr) {
        console.warn("Gemini API fallback triggered:", aiErr.message);
      }
    }

    // Smart keyword & tag matching fallback
    const terms = query.toLowerCase().split(/\s+/).filter((t) => t.length > 2);
    const scored = allApproved.map((p) => {
      const haystack = `${p.name} ${p.category} ${p.shortDescription} ${(p.tags || []).join(" ")} ${p.fileType}`.toLowerCase();
      let score = 0;
      for (const term of terms) {
        if (haystack.includes(term)) score += 2;
      }
      if (p.averageRating) score += p.averageRating * 0.2;
      return { product: p, score };
    });

    scored.sort((a, b) => b.score - a.score);
    const topMatches = scored.slice(0, 4).map((s) => s.product);

    res.json({
      success: true,
      summary: `Based on "${query}", here are the top recommended digital products from PixelMart.`,
      recommendations: topMatches,
      poweredBy: "PixelMart Smart Matcher",
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { recommendProducts };
