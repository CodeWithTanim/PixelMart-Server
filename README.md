# PixelMart - Digital Product Marketplace (API Server)

<div align="center">

[![API Backend](https://img.shields.io/badge/API%20Server-pixel--mart--server.vercel.app-1C1D18?style=for-the-badge&logo=express&logoColor=white)](https://pixel-mart-server.vercel.app/)
[![Live Application](https://img.shields.io/badge/Live%20Demo-pixel--mart--client.vercel.app-536236?style=for-the-badge&logo=vercel&logoColor=white)](https://pixel-mart-client.vercel.app/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-5.3-000000?style=for-the-badge&logo=express&logoColor=white)](https://expressjs.com/)
[![MongoDB](https://img.shields.io/badge/MongoDB-7.10-47A248?style=for-the-badge&logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![Stripe](https://img.shields.io/badge/Stripe-23.4-635BFF?style=for-the-badge&logo=stripe&logoColor=white)](https://stripe.com/)
[![License](https://img.shields.io/badge/License-MIT-green?style=for-the-badge)](LICENSE)

**A high-performance Express 5 & MongoDB REST API powering PixelMart's multi-role digital marketplace, Stripe Checkout fulfillment, and AI-assisted product discovery.**

[Explore Live API](https://pixel-mart-server.vercel.app/) • [Client Repository](https://github.com/CodeWithTanim/PixelMart) • [Report Issue](https://github.com/CodeWithTanim/PixelMart-Server/issues)

</div>

---

## 🌟 Executive Summary

**PixelMart-Server** is the standalone backend service for the **PixelMart** digital product marketplace. It provides a secure, role-protected REST API for catalog discovery, AI-powered product search, buyer/seller/admin workflows, coupon validation, Stripe Checkout session creation & verification, and dynamic site configuration.

Built with **Express 5**, **MongoDB**, **JWT/Jose**, and **Stripe**, the server enforces strict role-based access control (`buyer`, `seller`, `admin`), indexed MongoDB queries, and serverless-ready connection pooling.

---

## 🚀 Live Deployments

| Component | Target URL | Status | Description |
| :--- | :--- | :---: | :--- |
| **Backend REST API** | [https://pixel-mart-server.vercel.app/](https://pixel-mart-server.vercel.app/) | ![Operational](https://img.shields.io/badge/Status-Operational-brightgreen?style=flat-square) | Express 5 REST API deployed on Vercel Serverless |
| **Frontend Web App** | [https://pixel-mart-client.vercel.app/](https://pixel-mart-client.vercel.app/) | ![Operational](https://img.shields.io/badge/Status-Operational-brightgreen?style=flat-square) | Production Next.js 15 client deployed on Vercel Edge |

---

## ⚡ Key Engineering Highlights

- **Role-Based Access Control (RBAC)**: Middleware guards (`verifyToken`, `verifySeller`, `verifyAdmin`) validate JWTs and enforce strict permissions across Buyer, Seller, and Admin endpoints.
- **Stripe Checkout & Order Fulfillment**: Creates Stripe Checkout sessions with server-validated coupon discounts, verifies payment completion, records transactions, and unlocks digital asset downloads.
- **AI-Powered Product Finder**: Integrates Gemini-assisted natural-language product search alongside MongoDB full-text search and multi-criteria filtering.
- **Indexed MongoDB Architecture**: Pre-configured text, compound, and unique indexes on `products`, `orders`, `reviews`, and `sellerApplications` for fast query execution.
- **Dynamic CMS & Site Settings**: Admin-controlled endpoints for Hero Carousel slides, footer/contact settings, contact form inbox triage (`read`/`replied`), and platform-wide or seller-specific coupons.
- **Serverless-Ready Connection Pooling**: Lazy `connectDB()` singleton pattern ensures reliable MongoDB connections in both local Node.js and Vercel Serverless environments.

---

## 🏗️ Architecture & Data Flow

```mermaid
flowchart TD
    subgraph Client ["Client Layer (Next.js 15)"]
        WebApp["PixelMart Storefront & Dashboards"]
    end

    subgraph API ["Express 5 REST API"]
        CORS["CORS & Cookie Parser"]
        AuthGuard["JWT & Role Middleware (verifyToken / verifySeller / verifyAdmin)"]
        Routes["Domain Controllers (Products, Orders, Coupons, Slides, Settings)"]
    end

    subgraph Services ["External Services & Storage"]
        MongoDB[("MongoDB Atlas (Indexed Collections)")]
        Stripe["Stripe Checkout API"]
        Gemini["Gemini AI Search"]
    end

    WebApp -- "HTTPS + Bearer JWT" --> CORS
    CORS --> AuthGuard
    AuthGuard --> Routes
    Routes --> MongoDB
    Routes --> Stripe
    Routes --> Gemini
```

---

## 📡 Core API Domains

| Domain | Base Path | Key Capabilities |
| :--- | :--- | :--- |
| **Authentication** | `/api/auth` | Register, login, session verification, password & profile updates |
| **Products** | `/api/products` | Catalog listing, trending/featured, AI search, seller CRUD, publish/unpublish |
| **Categories & Slides** | `/api/categories`, `/api/slides` | Category management and Admin Hero Carousel CRUD |
| **Orders & Checkout** | `/api/orders`, `/api/checkout` | Stripe Checkout session creation, payment verification, digital downloads |
| **Coupons** | `/api/coupons` | Global & seller-specific coupon creation, toggling, deletion, validation |
| **Reviews** | `/api/reviews` | Verified buyer 1–5 star ratings, featured reviews, moderation |
| **Users & Sellers** | `/api/users`, `/api/seller-applications` | Creator profiles, role management, seller application approval/rejection |
| **Site Settings & Contact** | `/api/settings`, `/api/contact` | Footer/contact CMS updates and contact message inbox (`read`/`replied`) |

---

## 📂 Project Directory Structure

```text
PixelMart-Server/
├── index.js                  # Express 5 app, middleware, MongoDB connection & API routes
├── seed.js                   # Database seeder (demo users, products, orders, reviews, slides)
├── package.json              # Dependencies & npm scripts
├── package-lock.json         # Locked dependency tree
└── README.md                 # Server documentation
```

---

## 🛠️ Tech Stack & Dependencies

| Category | Technologies |
| :--- | :--- |
| **Runtime & Framework** | [Node.js 20+](https://nodejs.org/), [Express 5.3](https://expressjs.com/) |
| **Database** | [MongoDB](https://www.mongodb.com/) (`mongodb` v7.10 driver) |
| **Authentication & Security** | [jsonwebtoken](https://github.com/auth0/node-jsonwebtoken), [jose](https://github.com/panva/jose), `cookie-parser`, `cors` |
| **Payments** | [Stripe](https://stripe.com/) (`stripe` v23.4) |
| **Configuration** | [dotenv](https://github.com/motdotla/dotenv) |

---

## 💻 Local Development Setup

### 1. Prerequisites
- Node.js 20+ (LTS recommended)
- MongoDB instance (local or [MongoDB Atlas](https://www.mongodb.com/atlas))
- Stripe test account keys

### 2. Clone & Install
```bash
git clone https://github.com/CodeWithTanim/PixelMart-Server.git
cd PixelMart-Server
npm install
```

### 3. Configure Environment Variables
Create a `.env` file in the root directory:

```env
PORT=5000
MONGODB_URI=mongodb+srv://<username>:<password>@cluster.mongodb.net/PixelMart?retryWrites=true&w=majority
MONGODB_DATABASE_NAME=PixelMart
BETTER_AUTH_SECRET=your_shared_jwt_secret_min_32_chars
CLIENT_URL=http://localhost:3000
STRIPE_SECRET_KEY=sk_test_your_stripe_secret_key
GEMINI_API_KEY=your_gemini_api_key
```

### 4. Seed the Database (Optional)
```bash
npm run seed
```

### 5. Launch Development Server
```bash
npm run dev
```
The API server will start on `http://localhost:5000`.

---

## 🔒 Security Best Practices Implemented

1. **Strict Role Enforcement**: Every protected route validates the Bearer JWT and checks user roles (`buyer`, `seller`, `admin`) before executing database operations.
2. **Server-Side Price & Coupon Validation**: Checkout totals and coupon discounts are computed and verified on the server before creating Stripe Checkout sessions.
3. **CORS & Origin Control**: Configured to accept authenticated requests from trusted client origins.
4. **Environment Isolation**: All database URIs, JWT secrets, and Stripe secret keys are loaded strictly from server environment variables.

---

## 👤 Author & Full-Stack Profile

**MD. SAMIUR RAHMAN TANIM**
*Full Stack Developer | Modern Web Architect*

- 🌐 **Live Client**: [https://pixel-mart-client.vercel.app/](https://pixel-mart-client.vercel.app/)
- ⚙️ **Live Backend**: [https://pixel-mart-server.vercel.app/](https://pixel-mart-server.vercel.app/)
- 🐙 **GitHub**: [@CodeWithTanim](https://github.com/CodeWithTanim)
- 💼 **LinkedIn**: [Samiur Rahman Tanim](https://www.linkedin.com/in/codewithtanim)
- 📧 **Contact**: [codewithtanim+support@gmail.com](mailto:codewithtanim+support@gmail.com)

---

<div align="center">
  <sub>Built with passion for clean architecture, reliability, and modern API standards. © PixelMart Platform.</sub>
</div>
