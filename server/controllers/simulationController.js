import { findMatch } from "../services/demo.js";

import mongoose from "mongoose";
import Match from "../models/Match.js";
import { designated, startMatchSimulation } from "../services/simulationService.js";

export const startSimulation = async (req, res) => {
  try {
    const { id } = req.params;

    let match;

    if (id === "demo") {
      match = await findMatch(id);
    } else if (mongoose.isValidObjectId(id)) {
      match = await Match.findById(id);
    } else {
      return res.status(400).json({
        message: "Invalid match ID."
      });
    }

    if (!match) {
      return res.status(404).json({
        message: "Match not found."
      });
    }

    if (!match.isDemo || match.provider === "sportmonks") {
      return res.status(403).json({ message: "Only demo matches allow manual changes." });
    }

    if (!designated()) return res.status(409).json({ message: "Use the designated demo worker." });
    const started = await startMatchSimulation(match._id.toString());

    if (!started) {
      return res.status(409).json({
        message: "Match simulation is already running."
      });
    }

    return res.status(200).json({
      message: "Match simulation started successfully",
      matchId: id,
      status: "live"
    });

  } catch (error) {
    console.error("Start Simulation Error:", error.name);

    return res.status(500).json({
      message: "Failed to start match simulation."
    });
  }
};
