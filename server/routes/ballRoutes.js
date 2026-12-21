
import express from "express";
import { getMatchBalls } from "../controllers/ballController.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

// GET /api/matches/:id/balls?since=12
router.get("/:id/balls", protect, getMatchBalls);

export default router;
