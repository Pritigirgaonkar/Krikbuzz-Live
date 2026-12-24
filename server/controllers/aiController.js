import { findMatch, cycleBalls } from "../services/demo.js";

import mongoose from "mongoose";
import Match from "../models/Match.js";
import Ball from "../models/Ball.js";
import { askCricketQuestion } from "../services/aiService.js";

export const askMatchAI = async (req, res) => {
  try {
    const { id } = req.params;
    const { question } = req.body ?? {};

    if (!question || typeof question !== "string" || !question.trim()) {
      return res.status(400).json({
        message: "Please enter a valid question."
      });
    }

    if (question.length > 500) {
      return res.status(400).json({
        message: "Question cannot exceed 500 characters."
      });
    }

    let match;

    if (id === "demo") {
      match = await findMatch(id).lean();
    } else if (mongoose.isValidObjectId(id)) {
      match = await Match.findById(id).lean();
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

    const normalized = question.trim().replace(/\s+/g, " ");
    const needsBatters = /scorers?\b|most runs|top scored/i.test(normalized);
    const balls = needsBatters ? await Ball.find({ match: match._id, ...cycleBalls(match) })
      .select("innings batter batterRuns extras runs isLegal isWicket").lean() : [];
    const answer = await askCricketQuestion(normalized, match, balls);

    return res.status(200).json({ answer });

  } catch (error) {
    console.error("Ask Match AI Error:", error.name);
    return res.status(500).json({ message: "Unable to generate AI answer." });
  }
};
