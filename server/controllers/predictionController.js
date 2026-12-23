import { findMatch, cycleBalls, offset } from "../services/demo.js";
import mongoose from "mongoose";
import Match from "../models/Match.js";
import Ball from "../models/Ball.js";
import Prediction from "../models/Prediction.js";

const PREDICTION_BUCKETS = ["0-5", "6-10", "11+"];

class PredictionError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "PredictionError";
    this.status = status;
  }
}

// Preserve zero-based over numbering.
const getMatchLimits = (match) => {
  if (match.isDemo && match.provider !== "sportmonks") {
    return { maxInnings: 2, maxOvers: 20 };
  }

  const format = String(match.matchType || "")
    .trim()
    .toUpperCase()
    .replace(/[\s_-]/g, "");

  if (["T10", "T10I"].includes(format)) {
    return { maxInnings: 2, maxOvers: 10 };
  }

  if (["T20", "T20I", "TWENTY20"].includes(format)) {
    return { maxInnings: 2, maxOvers: 20 };
  }

  if (["ODI", "LISTA", "ONEDAY"].includes(format)) {
    return { maxInnings: 2, maxOvers: 50 };
  }

  if (["TEST", "TEST/5DAY", "TEST/4DAY", "FIRSTCLASS", "FC"].includes(format)) {
    return { maxInnings: 4, maxOvers: null };
  }

  return null;
};

const validateEligibility = (match, innings, over) => {
  if (match.status === "completed") {
    throw new PredictionError(400, "Predictions are closed for completed matches.");
  }

  if (!["upcoming", "live"].includes(match.status)) {
    throw new PredictionError(400, "Predictions are unavailable for this match.");
  }

  const limits = getMatchLimits(match);

  if (!limits) {
    throw new PredictionError(400, "Predictions are unavailable for this match format.");
  }

  if (innings > limits.maxInnings) {
    throw new PredictionError(400, "Invalid innings for this match format.");
  }

  if (limits.maxOvers !== null && over >= limits.maxOvers) {
    throw new PredictionError(400, "Invalid over for this match format.");
  }

  if (innings < match.currentInnings) {
    throw new PredictionError(400, "Prediction is closed for a completed innings.");
  }

  const inningsData = match.innings.find(
    (item) => item.inningsNumber === innings
  );

  if (inningsData?.score?.wickets >= 10) {
    throw new PredictionError(400, "Prediction is closed for this innings.");
  }

  const legalBalls = inningsData?.score?.legalBalls ?? 0;

  if (legalBalls > over * 6) {
    throw new PredictionError(409, "Prediction is closed. This over has already started.");
  }
};

export const createPrediction = async (req, res) => {
  try {
    const { id } = req.params;
    const { innings, over, bucket } = req.body ?? {};

    if (!req.user?._id) {
      return res.status(401).json({ message: "Authentication required." });
    }

    if (req.user.role !== "fan") {
      return res.status(403).json({
        message: "Only fans can submit predictions."
      });
    }

    if (id !== "demo" && !mongoose.isObjectIdOrHexString(id)) {
      return res.status(400).json({ message: "Invalid match ID." });
    }

    if (
      !Number.isSafeInteger(innings) ||
      innings < 1 ||
      innings > 4 ||
      !Number.isSafeInteger(over) ||
      over < 0 ||
      !PREDICTION_BUCKETS.includes(bucket)
    ) {
      return res.status(400).json({
        message: "Invalid innings, over or prediction bucket."
      });
    }


    const prediction = await mongoose.connection.transaction(
      async (session) => {
        const match = await findMatch(id).session(session);

        if (!match) {
          throw new PredictionError(404, "Match not found.");
        }

        validateEligibility(match, innings, over);

        // This guard coordinates only with transactions that also write this match.
        const guard = await Match.updateOne(
          { _id: match._id },
          { $inc: { __v: 1 } },
          { session, timestamps: false }
        );

        if (guard.matchedCount !== 1) {
          throw new PredictionError(409, "Match changed. Please retry your prediction.");
        }

        // Include illegal deliveries such as wides and no-balls.
        const started = await Ball.exists({
          match: match._id,
          innings,
          ...cycleBalls(match),
          over: { $gte: over }
        }).session(session);

        if (started) {
          throw new PredictionError(409, "Prediction is closed. This over has already started.");
        }

        // The existing compound unique index prevents duplicates.
        const [created] = await Prediction.create(
          [{
            match: match._id,
            user: req.user._id,
            innings,
            over: over + offset(match),
            ...(match.demoCycle && { demoCycle: match.demoCycle }),
            bucket,
            points: 0,
            isScored: false,
            settlementStatus: "pending"
          }],
          { session }
        );

        return created;
      },
      {
        readConcern: { level: "snapshot" },
        writeConcern: { w: "majority" }
      }
    );

    return res.status(201).json({
      message: "Prediction submitted successfully",
      prediction: {
        id: prediction._id,
        innings: prediction.innings,
        over,
        bucket: prediction.bucket,
        points: prediction.points,
        isScored: prediction.isScored,
        settlementStatus: prediction.settlementStatus
      }
    });

  } catch (error) {
    if (error instanceof PredictionError) {
      return res.status(error.status).json({ message: error.message });
    }

    if (error.code === 11000) {
      return res.status(409).json({
        message: "You have already submitted a prediction for this over."
      });
    }

    if (error.code === 112 || error.hasErrorLabel?.("TransientTransactionError")) {
      return res.status(409).json({
        message: "Match changed. Please retry your prediction."
      });
    }

    console.error("Create Prediction Error:", error.name);

    return res.status(500).json({
      message: "Failed to submit prediction."
    });
  }
};
