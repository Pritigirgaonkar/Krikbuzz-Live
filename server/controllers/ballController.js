
import Match from "../models/Match.js";
import Ball from "../models/Ball.js";

export const getMatchBalls = async (req, res) => {
  try {
    const { id } = req.params;
    const since = Math.max(0, Number(req.query.since) || 0);

    const match = await Match.findById(id);

    if (!match) {
      return res.status(404).json({
        message: "Match not found"
      });
    }

    const balls = await Ball.find({
      match: match._id,
      seq: { $gt: since }
    })
      .sort({ seq: 1 })
      .lean();

    return res.status(200).json({
      matchId: match._id,
      since,
      totalBalls: balls.length,
      balls
    });

  } catch (error) {
    console.error("Get Match Balls Error:", error.message);

    return res.status(500).json({
      message: "Failed to fetch match balls"
    });
  }
};
