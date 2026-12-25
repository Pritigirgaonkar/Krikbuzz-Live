import { startDemo, stopSimulations } from "./services/simulationService.js";

import express from "express";
import mongoose from "mongoose";
import { getLiveWorker } from "./services/liveSyncService.js";
import dotenv from "dotenv";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import { createServer } from "http";

import connectDB from "./config/db.js";
import { initializeSocket, receiveHub } from "./services/websocketService.js";
import { createHub } from "./services/redisHub.js";

import authRoutes from "./routes/authRoutes.js";
import matchRoutes from "./routes/matchRoutes.js";
import ballRoutes from "./routes/ballRoutes.js";
import predictionRoutes, { personalPredictionRoutes } from "./routes/predictionRoutes.js";
import leaderboardRoutes, { globalLeaderboardRoutes } from "./routes/leaderboardRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";
import aiRoutes from "./routes/aiRoutes.js";
import simulationRoutes from "./routes/simulationRoutes.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const main = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (main) {
  dotenv.config({ quiet: true, path: path.join(__dirname, ".env") });
  if (!process.env.MONGO_URI?.trim() || !process.env.JWT_SECRET?.trim()) {
    throw new Error("Missing required database or authentication configuration");
  }
  if (process.env.NODE_ENV === "production") {
    if (Buffer.byteLength(process.env.JWT_SECRET.trim()) < 32 ||
        !process.env.CLIENT_URL || new URL(process.env.CLIENT_URL).origin !== process.env.CLIENT_URL ||
        !process.env.CLIENT_URL.startsWith("https://")) {
      throw new Error("Production requires a 32-byte minimum signing secret and an HTTPS client origin");
    }
    if (process.env.DEMO_AUTO_START === "true" && process.env.DEMO_WORKER !== "true")
      throw new Error("Auto-start requires a designated demo worker");
  }
}

export const app = express();
if (process.env.NODE_ENV === "production" && process.env.RENDER === "true") {
  // Trust only the immediate ingress, ignoring caller-supplied X-Forwarded-For prefixes.
  app.set("trust proxy", 1);
}

// Middleware
app.use(cors({ origin: process.env.CLIENT_URL || "*" }));
app.disable("x-powered-by");
app.use(express.json());
app.use((err, req, res, next) => {
  if (!err.status) return next(err);
  res.status(err.status).json({ message: "Invalid request body." });
});

// API Routes
if (main) app.use("/api", (req, res, next) => {
  if (mongoose.connection.readyState === 1) return next();
  res.set("Retry-After", "5").status(503).json({
    status: "degraded", message: "Database temporarily unavailable."
  });
});
app.use("/api/auth", authRoutes);
app.use("/api/matches", matchRoutes);
app.use("/api/matches", ballRoutes);
app.use("/api/matches", predictionRoutes);
app.use("/api/matches", leaderboardRoutes);
app.use("/api/predictions", personalPredictionRoutes);
app.use("/api/leaderboard", globalLeaderboardRoutes);
app.use("/api/matches", chatRoutes);
app.use("/api/matches", aiRoutes);
app.use("/api/matches", simulationRoutes);

// Health check
app.get("/api/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    message: "Krikbuzz Live API is running"
  });
});

const PORT = process.env.PORT || 5000;

// Create one HTTP server for Express and Socket.IO
const httpServer = createServer(app);

const startServer = async () => {
  try {
    const startup = new AbortController();

    // Initialize Socket.IO
    const io = initializeSocket(httpServer);
    const worker = getLiveWorker();
    let closing = false;
    const shutdown = async () => {
      if (closing) return;
      closing = true;
      startup.abort();
      try {
        await Promise.all([worker.stop(), stopSimulations()]);
        if (io.hub?.worker) await io.hub.releaseWorker();
        io.hub?.close();
        io.nativeFeed.close();
        await new Promise(resolve => io.close(resolve));
        await mongoose.disconnect();
      } catch (error) {
        console.error("Shutdown failed", error.name);
        process.exitCode = 1;
      }
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
    if (process.env.REDIS_URL) {
      io.hub = await createHub(process.env.REDIS_URL, process.env.REDIS_CHANNEL || "krikbuzz:v1",
        receiveHub, () => { process.exitCode = 1; void shutdown(); });
      io.hub.worker = process.env.REDIS_WORKER === "true" && await io.hub.claimWorker();
      if (process.env.REDIS_WORKER === "true" && !io.hub.worker)
        throw new Error("Redis worker lease already held");
      if (closing) return;
    }
    const background = !io.hub || io.hub.worker;

    httpServer.listen(PORT, () => {
      console.log(`Krikbuzz server running on port ${PORT}`);
      console.log("Socket.IO server initialized successfully");
    });
    await connectDB(startup.signal);
    if (closing) return;

    if (background && process.env.DEMO_AUTO_START === "true" && !await startDemo() && !closing) {
      throw new Error("Unable to start the demo worker");
    }
    if (closing) return;
    if (background && process.env.LIVE_POLL_ENABLED === "true") worker.start(() => {
      io.nativeFeed.notifyHome();
      io.hub?.send("feed", worker.status());
    });
  } catch (error) {
    console.error("Server startup failed:", error.name);
    process.exit(1);
  }
};

if (main) startServer();
