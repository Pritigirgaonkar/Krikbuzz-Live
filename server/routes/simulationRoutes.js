
import express from "express";
import { startSimulation } from "../controllers/simulationController.js";
import { protect } from "../middleware/authMiddleware.js";
import { adminOnly } from "../middleware/adminMiddleware.js";

const router = express.Router();

router.post("/:id/simulate", protect, adminOnly, startSimulation);

export default router;
