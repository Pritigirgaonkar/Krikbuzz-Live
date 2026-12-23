import { findMatch, cyclePicks, publicPick } from "../services/demo.js";
import mongoose from "mongoose";
import Prediction from "../models/Prediction.js";
import User from "../models/User.js";

async function matchFilter(id, res) {
  if (id === undefined) return {};
  if (id !== "demo" && !mongoose.isObjectIdOrHexString(id)) {
    res.status(400).json({ message: "Invalid match ID." });
    return null;
  }
  const match = await findMatch(id).select("_id isDemo demoCycle").lean();
  if (match) return { match: match._id, ...cyclePicks(match) };
  res.status(404).json({ message: "Match not found." });
  return null;
}

// Already-scored historical rows remain readable without a backfill.
const settled = { $and: [
  { $eq: ["$isScored", true] },
  { $eq: [{ $ifNull: ["$settlementStatus", "settled"] }, "settled"] }
] };

async function totals(filter) {
  return Prediction.aggregate([
    { $match: filter },
    { $group: {
      _id: "$user",
      totalPredictions: { $sum: 1 },
      points: { $sum: { $cond: [settled, "$points", 0] } },
      settledPredictions: { $sum: { $cond: [settled, 1, 0] } },
      correctPredictions: { $sum: { $cond: [
        { $and: [settled, { $eq: ["$points", 10] }] }, 1, 0
      ] } },
      cancelledPredictions: { $sum: { $cond: [
        { $eq: ["$settlementStatus", "cancelled"] }, 1, 0
      ] } }
    } }
  ]);
}

export function stats(row = {}) {
  const { points = 0, totalPredictions = 0, settledPredictions = 0,
    correctPredictions = 0, cancelledPredictions = 0 } = row;
  return {
    points, totalPredictions, settledPredictions, correctPredictions, cancelledPredictions,
    pendingPredictions: totalPredictions - settledPredictions - cancelledPredictions,
    accuracy: settledPredictions ? Number((100 * correctPredictions / settledPredictions).toFixed(2)) : 0
  };
}

export function rankUsers(rows) {
  const compare = (a, b) => b.points - a.points ||
    b.correctPredictions - a.correctPredictions || b.accuracy - a.accuracy;
  let rank = 0;
  return [...rows].sort((a, b) => compare(a, b) || a.userId.localeCompare(b.userId))
    .map((row, i, sorted) => {
      if (!i || compare(row, sorted[i - 1])) rank = i + 1;
      return { rank, ...row };
    });
}

export const getLeaderboard = async (req, res) => {
  try {
    const filter = await matchFilter(req.params.id, res);
    if (!filter) return;
    const scores = await totals(filter);
    const users = await User.find({ _id: { $in: scores.map(s => s._id) } }).select("name").lean();
    const names = new Map(users.map(u => [String(u._id), u.name]));
    const rows = scores.filter(s => names.has(String(s._id))).map(s => ({
      userId: String(s._id), name: names.get(String(s._id)), ...stats(s)
    }));
    return res.status(200).json({ leaderboard: rankUsers(rows).map(row => ({
      ...row, user: { id: row.userId, name: row.name }, totalPoints: row.points
    })) });
  } catch {
    return res.status(500).json({ message: "Failed to retrieve leaderboard." });
  }
};

export const getGlobalLeaderboard = getLeaderboard;

export const getPredictionStats = async (req, res) => {
  try {
    const [row] = await totals({ user: req.user._id });
    return res.json({ stats: stats(row) });
  } catch {
    return res.status(500).json({ message: "Failed to retrieve prediction statistics." });
  }
};

export const getPredictionHistory = async (req, res) => {
  try {
    const { page = "1", limit = "25" } = req.query;
    const offset = (Number(page) - 1) * Number(limit);
    if (![page, limit].every(v => typeof v === "string" && /^[1-9]\d*$/.test(v)) ||
        !Number.isSafeInteger(offset) || Number(limit) > 100) {
      return res.status(400).json({ message: "Invalid page or limit (maximum 100)." });
    }
    const filter = await matchFilter(req.params.id, res);
    if (!filter) return;
    filter.user = req.user._id;
    const predictions = await Prediction.find(filter)
      .select("match demoCycle innings over bucket points isScored settlementStatus actualRuns actualBucket settledAt createdAt")
      .sort({ createdAt: -1, _id: -1 }).skip(offset).limit(Number(limit)).lean();
    return res.json({ predictions: predictions.map(publicPick), page: Number(page), limit: Number(limit) });
  } catch {
    return res.status(500).json({ message: "Failed to retrieve prediction history." });
  }
};
