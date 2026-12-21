# PixelMart Server

Backend API server for **PixelMart – Digital Product Marketplace**, built with Express.js, MongoDB, and Better Auth JWT/session verification using a modular architecture.

## Key Features
- **Modular Pattern**: Clean separation of routes, controllers, and middlewares (`users`, `categories`, `products`, `orders`, `reviews`, `sellerApplications`, `dashboard`, `ai`).
- **Role-Based Access Control (RBAC)**: Reusable `verifyToken`, `verifyAdmin`, `verifySeller`, and `verifyBuyer` middlewares.
- **Server-Side Search, Filtering, Sorting & Pagination**: Full-text search, category/price/rating/file-type filters, sorting, and paginated responses.
- **MongoDB Aggregation Pipelines**: Dynamic statistics for Buyer, Seller, and Admin dashboards with database indexes.
- **AI Product Recommendations**: `/api/ai/recommend` endpoint powered by Gemini AI (with smart keyword fallback).

## NPM Packages Used
- `express`, `cors`, `dotenv`, `mongodb`, `jsonwebtoken`, `jose`, `cookie-parser`

## Environment Variables
Configure `.env` with `PORT`, `MONGODB_URI`, `MONGODB_DATABASE_NAME`, `BETTER_AUTH_SECRET`, `CLIENT_URL`, and optional `GEMINI_API_KEY`.
