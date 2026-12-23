
import express from "express";

import {
  getMatchBalls,
  createBall
} from "../controllers/ballController.js";

import { protect } from "../middleware/authMiddleware.js";
import { adminOnly } from "../middleware/adminMiddleware.js";

const router = express.Router();

// GET all ball-by-ball records
router.get("/:id/balls", getMatchBalls);

// POST multiple ball records
router.post("/:id/balls", protect, adminOnly, createBall);

export default router;
