# PixelMart Server – Digital Product Marketplace API

Backend REST API for **PixelMart**, built with **Express.js**, **MongoDB**, **Stripe**, and **Better Auth** token/session verification.

- **Live API**: https://pixel-mart-server-seven.vercel.app
- **Client Repository**: https://github.com/CodeWithTanim/PixelMart

---

## Key Features

### Authentication & Role-Based Middleware
- **`verifyToken`**: Verifies Better Auth JWTs and MongoDB session tokens, handles expired/invalid tokens, and blocks suspended users (`403`).
- **`verifyAdmin`, `verifySeller`, `verifyBuyer`**: Enforces strict server-side role and resource ownership checks across all protected endpoints.

### Core API Modules
- **Products & Categories**: Full CRUD, server-side search (name, description, tags), multi-filter (category, price range, rating, file type), sorting, pagination, and private `fileStorageKey` protection.
- **Orders & Downloads**: Stripe Checkout Session creation, payment verification, webhook handling, and verified-purchaser digital asset downloads.
- **Reviews & Coupons**: Verified-buyer reviews (preventing self-reviews) and dynamic Admin/Seller coupon validation.
- **Dashboard Aggregations**: MongoDB Aggregation Pipelines and indexes for Buyer, Seller, and Admin analytics.
- **AI Recommendations**: `/api/ai/recommend` powered by Google Gemini (`gemini-2.0-flash`) with a smart keyword-matching fallback.
- **CMS & Support**: Admin-managed Hero Slides (`/api/slides`), Footer/Contact settings (`/api/settings/footer`), and Contact Messages (`/api/contacts`).

---

## NPM Packages Used

- `express`, `cors`, `dotenv`, `mongodb`, `jsonwebtoken`, `jose`, `cookie-parser`, `stripe`

---

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure `.env` with `PORT`, `MONGODB_URI`, `MONGODB_DATABASE_NAME`, `BETTER_AUTH_SECRET`, `CLIENT_URL`, `STRIPE_SECRET_KEY`, and `GEMINI_API_KEY`.
3. Start the server:
   ```bash
   npm start
   ```
