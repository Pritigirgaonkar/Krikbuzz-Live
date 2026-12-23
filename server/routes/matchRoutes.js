
import express from "express";
import { getMatches } from "../controllers/matchController.js";
import {
  syncCurrentMatches,
  syncFixture,
  syncLiveMatches,
  syncMatchBalls
} from "../controllers/cricketSyncController.js";

import { protect } from "../middleware/authMiddleware.js";
import { adminOnly } from "../middleware/adminMiddleware.js";

const router = express.Router();

// GET /api/matches - Get all saved matches
router.get("/", getMatches);

// POST /api/matches/sync - Fetch and save current cricket matches
router.post("/sync", protect, adminOnly, syncCurrentMatches);
router.post("/provider/:providerMatchId/sync", protect, adminOnly, syncFixture);

// POST /api/matches/live - Sync live scores
router.post("/live", protect, adminOnly, syncLiveMatches);

router.post("/:id/balls/sync", protect, adminOnly, syncMatchBalls);

export default router;
