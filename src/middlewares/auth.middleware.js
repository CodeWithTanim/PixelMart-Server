const { ObjectId } = require("mongodb");
const jwt = require("jsonwebtoken");
const env = require("../config/env");
const { getCollections } = require("../config/db");

/**
 * Extracts token from Authorization header or Better Auth cookies.
 */
function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  if (req.cookies) {
    return (
      req.cookies["better-auth.session_token"] ||
      req.cookies["__Secure-better-auth.session_token"] ||
      null
    );
  }
  return null;
}

/**
 * Resolves user from a JWT or Better Auth session token in MongoDB.
 */
async function resolveUserFromToken(token) {
  if (!token) return null;
  const { users, sessions } = getCollections();

  // 1. Try verifying as a signed JWT
  try {
    const decoded = jwt.verify(token, env.BETTER_AUTH_SECRET);
    const userId = decoded.sub || decoded.id || decoded.userId;
    if (userId) {
      const query = ObjectId.isValid(userId)
        ? { $or: [{ _id: new ObjectId(userId) }, { id: userId }] }
        : { id: userId };
      const user = await users.findOne(query);
      if (user) return user;
    }
  } catch {
    // Not a standard JWT or signature mismatch; fall through to Better Auth session lookup
  }

  // 2. Better Auth session token format: "<token>.<signature>" or raw token
  const rawSessionToken = token.includes(".") ? token.split(".")[0] : token;
  const session = await sessions.findOne({
    $or: [{ token: rawSessionToken }, { token }],
  });

  if (!session) return null;
  if (session.expiresAt && new Date(session.expiresAt) < new Date()) {
    return { expired: true };
  }

  const userQuery = ObjectId.isValid(session.userId)
    ? { $or: [{ _id: new ObjectId(session.userId) }, { id: String(session.userId) }] }
    : { id: String(session.userId) };

  return await users.findOne(userQuery);
}

/**
 * Middleware: Requires valid authentication token/session.
 */
async function verifyToken(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ success: false, message: "Authentication required. No token provided." });
    }

    const user = await resolveUserFromToken(token);
    if (!user) {
      return res.status(401).json({ success: false, message: "Invalid authentication token or session." });
    }
    if (user.expired) {
      return res.status(401).json({ success: false, message: "Session expired. Please log in again." });
    }
    if (user.status === "blocked") {
      return res.status(403).json({
        success: false,
        message: "Your account has been blocked by an administrator.",
      });
    }

    req.user = {
      id: String(user._id),
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role || "buyer",
      status: user.status || "active",
      image: user.image || "",
    };

    next();
  } catch (error) {
    console.error("verifyToken error:", error);
    return res.status(401).json({ success: false, message: "Authentication failed." });
  }
}

/**
 * Middleware: Attaches user if authenticated, otherwise proceeds as guest.
 */
async function optionalAuth(req, res, next) {
  try {
    const token = extractToken(req);
    if (token) {
      const user = await resolveUserFromToken(token);
      if (user && !user.expired && user.status !== "blocked") {
        req.user = {
          id: String(user._id),
          _id: user._id,
          name: user.name,
          email: user.email,
          role: user.role || "buyer",
          status: user.status || "active",
          image: user.image || "",
        };
      }
    }
  } catch {
    // Ignore errors for optional auth
  }
  next();
}

function requireRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required." });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Access denied. Required role: ${allowedRoles.join(" or ")}.`,
      });
    }
    next();
  };
}

const verifyAdmin = requireRoles("admin");
const verifySeller = requireRoles("seller", "admin");
const verifyBuyer = requireRoles("buyer", "seller", "admin");

module.exports = {
  verifyToken,
  optionalAuth,
  verifyAdmin,
  verifySeller,
  verifyBuyer,
  requireRoles,
};
