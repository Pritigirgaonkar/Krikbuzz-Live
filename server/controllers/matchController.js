import { findMatch } from "../services/demo.js";
import { getLiveWorker } from "../services/liveSyncService.js";
import { liveStatus } from "../services/websocketService.js";
import { completedResult } from "../services/aiService.js";

import Match from "../models/Match.js";

export const getMatches = async (req, res) => {
  try {
    const { status } = req.query;

    const filter = {};

    if (status) {
      const allowedStatuses = ["live", "upcoming", "completed"];

      if (!allowedStatuses.includes(status)) {
        return res.status(400).json({
          message: "Invalid status. Use live, upcoming or completed."
        });
      }

      filter.status = status;
    }

    const matches = await Match.find(filter).sort({
      matchDate: 1
    });

    // The unfiltered Home Page already has every candidate. Match findMatch's
    // lowest ObjectId rule without a second Atlas round trip.
    const candidates = matches.filter(m => m.isDemo && m.provider !== "sportmonks");
    let demo = null;
    if (candidates.length) {
      demo = status ? await findMatch("demo").select("_id").lean()
        : candidates.reduce((a, b) => String(a._id) < String(b._id) ? a : b);
    }
    const publicMatches = matches.map(m => {
      const { demoOwner, demoLeaseUntil, ...fields } = m.toJSON();
      if (fields.status === "completed" && !fields.result) fields.result = completedResult(fields);
      return { ...fields, id: String(m._id) === String(demo?._id) ? "demo" : String(m._id) };
    });
    return res.status(200).json({
      liveFeed: liveStatus(getLiveWorker()),
      totalMatches: matches.length,
      matches: publicMatches
    });

  } catch (error) {
    console.error("Get Matches Error:", error.name);

    return res.status(500).json({
      message: "Internal server error"
    });
  }
};
