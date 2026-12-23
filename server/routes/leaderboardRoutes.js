import { protect } from "../middleware/authMiddleware.js";

import express from "express";
import { getLeaderboard, getGlobalLeaderboard } from "../controllers/leaderboardController.js";

const router = express.Router();

export const globalLeaderboardRoutes = express.Router();
globalLeaderboardRoutes.get("/", getGlobalLeaderboard);

router.get("/:id/leaderboard", protect, getLeaderboard);

export default router;
