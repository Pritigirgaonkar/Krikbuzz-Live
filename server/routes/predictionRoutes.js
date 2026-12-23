
import express from "express";
import { createPrediction } from "../controllers/predictionController.js";
import { getPredictionHistory, getPredictionStats } from "../controllers/leaderboardController.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.post("/:id/predictions", protect, createPrediction);

router.get("/:id/predictions/me", protect, getPredictionHistory);

export const personalPredictionRoutes = express.Router();
personalPredictionRoutes.get("/me", protect, getPredictionHistory);
personalPredictionRoutes.get("/me/stats", protect, getPredictionStats);

export default router;
