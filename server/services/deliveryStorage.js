import Match from "../models/Match.js";
import { settlePredictions } from "./predictionScoringService.js";
import Ball from "../models/Ball.js";
import { publicBall } from "./ballReplay.js";
import { publishCommit } from "./websocketService.js";

export class SequenceConflict extends Error {}

// Write the same document as prediction submission. A stale snapshot must abort.
export async function lockMatch(filter, session) {
  const match = await Match.findOneAndUpdate(filter, { $inc: { __v: 1 } }, {
    session, timestamps: false, returnDocument: "after"
  });
  if (!match) throw new SequenceConflict("Match unavailable for delivery settlement");
  return match;
}

// Provider IDs identify events. Sequence numbers are immutable replay cursors.
export function planDeliveries(existing, rows) {
  const byId = new Map(existing.map(b => [b.providerBallId, b]));
  if (existing.length > rows.length || existing.some(b =>
    !b.providerBallId || rows[b.seq - 1]?.providerBallId !== b.providerBallId)) {
    throw new SequenceConflict("Legacy records or changed delivery order require review");
  }
  const operations = [];
  let inserted = 0;
  let updated = 0;
  for (const row of rows) {
    const { match, providerBallId, seq, ...fields } = row;
    const old = byId.get(providerBallId);
    if (!old) {
      operations.push({ insertOne: { document: new Ball(row) } });
      inserted++;
    } else if (Object.keys(fields).some(key => fields[key] !== old[key])) {
      operations.push({ updateOne: {
        filter: { _id: old._id, match, providerBallId, seq },
        update: { $set: fields }
      } });
      updated++;
    }
  }
  return { operations, inserted, updated, skipped: rows.length - inserted - updated };
}

export async function storeDeliveries(matchId, rows, baseline, saveScore) {
  const session = await Ball.startSession();
  try {
    session.startTransaction({ readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
    const existing = await Ball.find({ match: matchId }).session(session).sort({ seq: 1 }).lean();
    // A second worker may have committed while this worker fetched the fixture.
    const { operations, ...counts } = planDeliveries(existing, rows);
    if (operations.length) {
      if (existing.length !== baseline.length || existing.some((b, i) =>
        !b._id.equals(baseline[i]._id) || b.updatedAt?.getTime() !== baseline[i].updatedAt?.getTime())) {
        throw new SequenceConflict("Another synchronization committed. Retry with fresh data");
      }
      const result = await Ball.bulkWrite(operations, { session, ordered: true });
      if (result.matchedCount !== counts.updated || result.insertedCount !== counts.inserted) {
        throw new SequenceConflict("Delivery write counts changed");
      }
    }
    const changes = await saveScore?.(session);
    let settlements = [];
    if (operations.length || changes?.score) {
      const match = await lockMatch({ _id: matchId, provider: "sportmonks", isDemo: false }, session);
      settlements = await settlePredictions(match, session);
    }
    const inserted = [];
    const corrected = [];
    for (const op of operations) {
      if (op.insertOne) inserted.push(publicBall(op.insertOne.document));
      else {
        const { seq, _id } = op.updateOne.filter;
        corrected.push(publicBall({ ...rows[seq - 1], _id }));
      }
    }
    await session.commitTransaction();
    publishCommit(matchId, { inserted, corrected, ...changes, settlements });
    return counts;
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
}
