
import express from "express";
import { getLeaderboard, getGlobalLeaderboard } from "../controllers/leaderboardController.js";

const router = express.Router();

export const globalLeaderboardRoutes = express.Router();
globalLeaderboardRoutes.get("/", getGlobalLeaderboard);

router.get("/:id/leaderboard", getLeaderboard);

export default router;
