import { findMatch } from "../services/demo.js";
import { publicBall, replayBalls } from "../services/ballReplay.js";

import Match from "../models/Match.js";
import Ball from "../models/Ball.js";
import { settlePredictions } from "../services/predictionScoringService.js";
import { lockMatch, SequenceConflict } from "../services/deliveryStorage.js";
import { publishCommit } from "../services/websocketService.js";

// GET: Fetch ball-by-ball data
export const getMatchBalls = async (req, res) => {
  try {
    const { id } = req.params;
    const { since: cursor = "0" } = req.query;
    const since = Number(cursor);
    if ((id !== "demo" && !/^[a-f\d]{24}$/i.test(id)) || typeof cursor !== "string" ||
        !/^\d+$/.test(cursor) || !Number.isSafeInteger(since)) {
      return res.status(400).json({ message: "Invalid match ID or sequence cursor" });
    }

    const match = await findMatch(id);

    if (!match) {
      return res.status(404).json({
        message: "Match not found"
      });
    }

    return res.status(200).json({ balls: await replayBalls(match._id, since) });
  } catch (error) {
    console.error("Get Match Balls Error:", error.name);

    return res.status(500).json({
      message: "Failed to fetch ball data"
    });
  }
};


// POST: Insert multiple balls into MongoDB
export const createBall = async (req, res) => {
  try {
    const { id } = req.params;

    const match = await findMatch(id);

    if (!match) {
      return res.status(404).json({
        message: "Match not found"
      });
    }

    if (!match.isDemo || match.provider === "sportmonks") {
      return res.status(403).json({ message: "Only demo matches allow manual changes." });
    }

    const ballsData = Array.isArray(req.body)
      ? req.body
      : req.body.balls;

    if (!Array.isArray(ballsData) || ballsData.length === 0) {
      return res.status(400).json({
        message: "Please provide a non-empty balls array"
      });
    }

    const preparedBalls = ballsData.map((ball) => ({
      match: match._id,
      seq: ball.seq,
      innings: ball.innings,
      over: ball.over,
      ballInOver: ball.ballInOver,
      batter: ball.batter,
      bowler: ball.bowler,
      runs: ball.runs ?? 0,
      batterRuns: ball.batterRuns ?? 0,
      extras: ball.extras ?? 0,
      extraType: ball.extraType ?? "none",
      isLegal: ball.isLegal ?? true,
      isWicket: ball.isWicket ?? false,
      wicketType: ball.wicketType ?? null,
      commentary: ball.commentary ?? ""
    }));

    const { balls, settlements } = await Match.db.transaction(async session => {
      const demo = await lockMatch({
        _id: match._id, isDemo: true, provider: { $ne: "sportmonks" },
        status: { $ne: "completed" }
      }, session);
      const last = await Ball.findOne({ match: demo._id }).sort({ seq: -1 }).session(session);
      preparedBalls.sort((a, b) => a.seq - b.seq);
      if (preparedBalls.some((b, i) => !Number.isSafeInteger(b.seq) ||
          b.seq <= (i ? preparedBalls[i - 1].seq : last?.seq ?? 0) ||
          !/^[1-6]$/.test(String(b.ballInOver)))) {
        throw new SequenceConflict("Invalid delivery position or stale sequence.");
      }
      const balls = await Ball.insertMany(preparedBalls, { session });
      return { balls, settlements: await settlePredictions(demo, session) };
    });

    publishCommit(match._id, { inserted: balls.map(publicBall).sort((a, b) => a.seq - b.seq),
      corrected: [], settlements, isDemo: true });
    return res.status(201).json({
      message: "Balls saved successfully",
      totalInserted: balls.length,
      balls
    });

  } catch (error) {
    if (error instanceof SequenceConflict) {
      return res.status(409).json({ message: error.message });
    }
    console.error("Bulk Ball Insert Error:", error.name);

    return res.status(400).json({
      message: "Failed to save balls"
    });
  }
};
