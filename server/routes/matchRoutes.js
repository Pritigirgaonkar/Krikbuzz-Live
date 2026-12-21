
import express from "express";
import { getMatches } from "../controllers/matchController.js";
import { syncCurrentMatches } from "../controllers/cricketSyncController.js";

const router = express.Router();

// GET /api/matches - Get all saved matches
router.get("/", getMatches);

// POST /api/matches/sync - Fetch and save current cricket matches
router.post("/sync", syncCurrentMatches);

export default router;
