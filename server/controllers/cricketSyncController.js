
import Match from "../models/Match.js";
import { summarizeReal } from "../services/inningsSummary.js";
import { sharedHub } from "../services/websocketService.js";
import Ball from "../models/Ball.js";
import { mapDeliveries, DeliveryError } from "../services/deliveryMapper.js";
import { storeDeliveries, SequenceConflict } from "../services/deliveryStorage.js";

import {
  fetchAllMatches,
  fetchFixture,
  fetchMatchDeliveries
} from "../services/cricketApiService.js";

import { getLiveWorker } from "../services/liveSyncService.js";
import { mapFixture, validId } from "../services/fixtureMapper.js";

const storeFixture = async (data) => {
  const { provider, providerMatchId, ...fields } = data;
  const result = await Match.findOneAndUpdate(
    { provider, providerMatchId },
    { $set: fields },
    { upsert: true, returnDocument: "after", runValidators: true, includeResultMetadata: true }
  );
  void summarizeReal(result.value);
  return { match: result.value, created: Boolean(result.lastErrorObject?.upserted) };
};

export const syncFixture = async (req, res) => {
  const id = req.params.providerMatchId;
  if (!validId(id)) {
    return res.status(400).json({ message: "A positive numeric fixture ID is required" });
  }
  let item;
  try {
    item = await fetchFixture(id);
  } catch {
    return res.status(502).json({ message: "Unable to retrieve Sportmonks fixture" });
  }
  if (item === null) {
    return res.status(404).json({ message: "Sportmonks fixture not found" });
  }
  try {
    const data = await mapFixture(item);
    if (!data || data.providerMatchId !== id) {
      return res.status(422).json({ message: "Incomplete or mismatched Sportmonks fixture" });
    }
    const { match, created } = await storeFixture(data);
    return res.status(created ? 201 : 200).json({
      matchId: match._id,
      providerMatchId: match.providerMatchId,
      created
    });
  } catch {
    return res.status(500).json({ message: "Failed to store fixture" });
  }
};

export const syncCurrentMatches = async (req, res) => {
  try {
    const { page, offset = "0" } = req.query;
    if ((page !== undefined && !validId(page)) ||
        (page === undefined && offset !== "0" && !validId(offset))) {
      return res.status(400).json({ message: "Invalid page or offset" });
    }
    const result = await fetchAllMatches(Number(offset), page === undefined ? undefined : Number(page));
    const { matches, info } = result;
    let saved = 0;
    let updated = 0;
    let skipped = 0;
    for (const item of matches) {
      const data = await mapFixture(item);
      if (!data) {
        skipped++;
        continue;
      }
      const { created } = await storeFixture(data);
      if (created) saved++;
      else updated++;
    }

    return res.status(200).json({
      message: "Sportmonks matches synced successfully",
      offset: page === undefined ? Number(offset) : (info.current_page - 1) * info.per_page,
      page: info.current_page,
      totalFetched: matches.length,
      saved,
      updated,
      skipped,
      apiInfo: result.info
    });

  } catch (error) {
    console.error("Sportmonks Sync Error:", error.name);

    return res.status(500).json({
      message: "Failed to sync cricket matches"
    });
  }
};


export const syncLiveMatches = async (req, res) => {
  try {
    if (sharedHub() && !sharedHub().worker)
      return res.status(409).json({ message: "Use the designated live worker." });
    const result = await getLiveWorker().runOnce();
    return res.status(200).json({ message: "Live sync cycle finished", ...result });
  } catch (error) {
    console.error("Live Sync Error:", error.name);

    return res.status(500).json({
      message: "Failed to sync live matches"
    });
  }
};


export const syncMatchBalls = async (req, res) => {
  const { id } = req.params;
  if (!/^[a-f\d]{24}$/i.test(id)) {
    return res.status(400).json({ message: "Use the MongoDB match ID" });
  }
  try {
    const match = await Match.findOne({ _id: id, provider: "sportmonks", isDemo: false }).lean();
    if (!match) return res.status(404).json({ message: "Sportmonks match not found" });
    if (!/^[1-9]\d*$/.test(match.providerMatchId)) {
      return res.status(422).json({ message: "Invalid stored provider fixture ID" });
    }
    const baseline = await Ball.find({ match: match._id }).select("_id updatedAt").sort({ seq: 1 }).lean();
    let fixture;
    try {
      fixture = await fetchMatchDeliveries(match.providerMatchId);
    } catch {
      return res.status(502).json({ message: "Unable to retrieve Sportmonks deliveries" });
    }
    if (fixture === null) return res.status(404).json({ message: "Provider fixture not found" });
    if (!fixture?.balls?.length) return res.status(422).json({ message: "No deliveries available" });

    const { rows, totals } = mapDeliveries(match, fixture);
    const counts = await storeDeliveries(match._id, rows, baseline);
    return res.status(200).json({
      message: "Ball-by-ball sync completed",
      matchId: match._id,
      fixtureId: match.providerMatchId,
      totalFetched: rows.length,
      ...counts,
      innings: totals
    });
  } catch (error) {
    if (error instanceof DeliveryError) return res.status(422).json({ message: error.message });
    if (error instanceof SequenceConflict || [11000, 112].includes(error.code) ||
        error.hasErrorLabel?.("TransientTransactionError")) {
      return res.status(409).json({
        message: error instanceof SequenceConflict ? error.message : "Concurrent delivery sync. Retry."
      });
    }
    console.error("Ball Sync Error:", error.name);
    return res.status(500).json({ message: "Ball sync failed" });
  }
};
