import { protect } from "../middleware/authMiddleware.js";

import express from "express";
import { askMatchAI } from "../controllers/aiController.js";

import { rateLimit } from "express-rate-limit";

const router = express.Router();
const limit = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: true, legacyHeaders: false });

router.post("/:id/ask", protect, limit, askMatchAI);

export default router;
