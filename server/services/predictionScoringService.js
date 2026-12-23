import { cycleBalls, cyclePicks, publicPick } from "./demo.js";
import Ball from "../models/Ball.js";
import Prediction from "../models/Prediction.js";

const buckets = ["0-5", "6-10", "11+"];
const key = (innings, over) => innings + ":" + over;

// Each verified delivery carries its complete team total, including extras.
export function planSettlements(match, balls, predictions) {
  const overs = new Map();
  const wickets = new Map();
  for (const ball of balls) {
    const id = key(ball.innings, ball.over);
    const result = overs.get(id) ?? { runs: 0, legal: 0 };
    result.runs += ball.runs;
    if (ball.isLegal) result.legal++;
    if (result.legal > 6 || !Number.isSafeInteger(result.runs) || result.runs < 0) {
      throw new Error("Invalid over totals");
    }
    overs.set(id, result);
    if (ball.isWicket) wickets.set(ball.innings, (wickets.get(ball.innings) ?? 0) + 1);
  }

  const changes = [];
  for (const p of predictions) {
    // Missing status identifies historical predictions. Never backfill implicitly.
    if (!["pending", "settled", "cancelled"].includes(p.settlementStatus)) continue;
    const over = overs.get(key(p.innings, p.over));
    const ended = match.status === "completed" || p.innings < match.currentInnings ||
      wickets.get(p.innings) >= 10;
    let next;
    if (over && (over.legal === 6 || ended)) {
      const index = over.runs <= 5 ? 0 : over.runs <= 10 ? 1 : 2;
      const guess = buckets.indexOf(p.bucket);
      if (guess < 0) throw new Error("Invalid prediction bucket");
      next = {
        settlementStatus: "settled", isScored: true,
        actualRuns: over.runs, actualBucket: buckets[index],
        points: [10, 3, 0][Math.abs(guess - index)]
      };
    } else {
      // A correction can reopen an over. Never keep stale awarded points.
      next = { settlementStatus: ended ? "cancelled" : "pending", isScored: false, points: 0 };
    }
    const sameResult = next.actualRuns === p.actualRuns && next.actualBucket === p.actualBucket;
    const finalized = next.settlementStatus !== "pending";
    if (sameResult && finalized === Boolean(p.settledAt) &&
        Object.entries(next).every(([field, value]) => p[field] === value)) continue;
    if (finalized) next.settledAt = new Date();
    changes.push({
      predictionId: p._id, userId: p.user, innings: p.innings, over: p.over,
      previousStatus: p.settlementStatus, pointsDelta: next.points - p.points, result: next
    });
  }
  return changes;
}

export async function settlePredictions(match, session) {
  if (!session?.inTransaction()) throw new Error("Settlement requires a transaction");
  const predictions = await Prediction.find({
    match: match._id, ...cyclePicks(match), settlementStatus: { $in: ["pending", "settled", "cancelled"] }
  }).session(session).lean();
  if (!predictions.length) return [];
  const balls = await Ball.find({ match: match._id, ...cycleBalls(match) })
    .select("innings over runs isLegal isWicket").session(session).lean();
  const changes = planSettlements(match, balls, predictions.map(publicPick));
  if (!changes.length) return [];
  const operations = changes.map(({ predictionId, previousStatus, result }) => {
    const update = { $set: result };
    if (!result.isScored) {
      update.$unset = { actualRuns: 1, actualBucket: 1 };
      if (!result.settledAt) update.$unset.settledAt = 1;
    }
    return { updateOne: {
      filter: { _id: predictionId, match: match._id, settlementStatus: previousStatus },
      update
    } };
  });
  const write = await Prediction.bulkWrite(operations, { session, ordered: true });
  if (write.matchedCount !== operations.length) throw new Error("Prediction changed during settlement");
  return changes;
}
