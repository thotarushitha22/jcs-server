const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const client = require("prom-client");
require("dotenv").config();

// ===============================
// DATABASE
// ===============================
const { sequelize } = require("./config/db");

// ===============================
// MODELS
// ===============================
require("./models/Order");
require("./models/User");
require("./models/Product");
require("./models/Category");
require("./models/Wishlist");

// ===============================
// ROUTES
// ===============================
const authRoutes = require("./routes/authRoutes");
const merchantRoutes = require("./routes/merchantRoutes");
const productRoutes = require("./routes/productRoutes");
const adminRoutes = require("./routes/adminRoutes");
const categoryRoutes = require("./routes/categoryRoutes");
const orderRoutes = require("./routes/orderRoutes");
const paymentRoutes = require("./routes/paymentRoutes");
const wishlistRoutes = require("./routes/wishlistRoutes");
const chatRoutes = require("./routes/chatbot");

// ===============================
// APP
// ===============================
const app = express();
const PORT = process.env.PORT || 5000;

// ===============================
// CORS
// ===============================
const allowedOrigins = [
    "http://localhost:5173",
    "http://localhost:5174",
    "http://localhost:5175",
    "http://localhost:3000",
    "https://jcs.thotarushitha22.workers.dev",
    "https://jcs-admin.thotarushitha22.workers.dev",
    "https://jcs-logistics.thotarushitha22.workers.dev",
    "https://jcs-delivery.thotarushitha22.workers.dev",
    
    // --- YOUR AWS S3 URLS ---
    "http://jcs-user-frontend-20261127060319675400000004.s3-website-us-east-1.amazonaws.com",
    "http://jcs-admin-frontend-20261127060319675400000002.s3-website-us-east-1.amazonaws.com",
    "http://jcs-delivery-frontend-20261127060319675400000001.s3-website-us-east-1.amazonaws.com",
    "http://jcs-warehouse-frontend-20261127060319675400000003.s3-website-us-east-1.amazonaws.com"
];

app.use(
    cors({
        origin: function (origin, callback) {
            if (!origin) return callback(null, true);
            if (allowedOrigins.includes(origin)) return callback(null, true);
            console.log("Blocked CORS origin:", origin);
            return callback(new Error("The CORS policy for this site does not allow access."), false);
        },
        credentials: true,
    })
);

// ===============================
// BODY PARSERS
// ===============================
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

// ===============================
// METRICS (Prometheus / Grafana)
// ===============================
client.collectDefaultMetrics(); // CPU, memory, event loop lag, GC

const httpDuration = new client.Histogram({
    name: "http_request_duration_seconds",
    help: "HTTP request duration in seconds",
    labelNames: ["method", "route", "status_code"],
    buckets: [0.05, 0.1, 0.3, 0.5, 1, 2, 5],
});

// Measure every request (except the metrics scrape itself)
app.use((req, res, next) => {
    if (req.path === "/metrics") return next();
    const end = httpDuration.startTimer();
    res.on("finish", () => {
        // Use the route pattern (e.g. /api/orders/:id) so labels stay small
        const route = req.route ? req.baseUrl + req.route.path : "unmatched";
        end({ method: req.method, route, status_code: res.statusCode });
    });
    next();
});

// Protect /metrics with a bearer token (set METRICS_TOKEN in .env and on Render)
const requireMetricsToken = (req, res, next) => {
    const expected = process.env.METRICS_TOKEN;
    if (!expected) {
        return res.status(403).json({ success: false, message: "Metrics are disabled: METRICS_TOKEN is not set." });
    }
    const header = req.get("authorization") || "";
    const provided = header.startsWith("Bearer ") ? header.slice(7) : "";
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(401).json({ success: false, message: "Unauthorized" });
    }
    next();
};

app.get("/metrics", requireMetricsToken, async (req, res) => {
    try {
        res.set("Content-Type", client.register.contentType);
        res.end(await client.register.metrics());
    } catch (err) {
        res.status(500).end(String(err));
    }
});

// ===============================
// API ROUTES
// ===============================
app.use("/api/auth", authRoutes);
app.use("/api/merchant", merchantRoutes);
app.use("/api/products", productRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/payment", paymentRoutes);
app.use("/api/wishlist", wishlistRoutes);
app.use("/api/chat", chatRoutes);

// ===============================
// HOME & HEALTH CHECK
// ===============================
app.get("/", (req, res) => {
    res.json({ success: true, message: "JCS Global API is running" });
});

app.get("/api", (req, res) => {
    res.json({
        success: true,
        message: "JCS Global API is running",
        routes: {
            auth: "/api/auth",
            merchant: "/api/merchant",
            products: "/api/products",
            admin: "/api/admin",
            categories: "/api/categories",
            orders: "/api/orders",
            payment: "/api/payment",
            wishlist: "/api/wishlist",
            chat: "/api/chat",
        },
    });
});

// ===============================
// 404 & ERROR HANDLERS
// ===============================
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: "Route not found",
        path: req.originalUrl,
    });
});

app.use((err, req, res, next) => {
    console.error("SERVER ERROR:", err);
    res.status(err.status || 500).json({
        success: false,
        message: err.message || "Internal server error",
    });
});

// ===============================
// START SERVER & SYNC DATABASE
// ===============================
app.listen(PORT, async () => {
    console.log("========================================");
    console.log("JCS GLOBAL SERVER");
    console.log("========================================");
    console.log(`Server running on port ${PORT}`);
    console.log(`API:     http://localhost:${PORT}/api`);
    console.log(`Payment: http://localhost:${PORT}/api/payment`);
    console.log(`Metrics: http://localhost:${PORT}/metrics (token required)`);
    console.log("========================================");

    try {
        await sequelize.authenticate();
        console.log("PostgreSQL connected successfully to Neon!");

        // Removed { alter: true } to prevent Sequelize from generating broken ENUM conversion SQL
        await sequelize.sync();
        console.log("Database schema verified: constraints, roles, and tables resolved.");
    } catch (error) {
        console.error("Database connection failed:", error);
    }
});