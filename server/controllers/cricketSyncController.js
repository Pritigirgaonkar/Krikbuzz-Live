
import Match from "../models/Match.js";
import { fetchAllMatches } from "../services/cricketApiService.js";

// Identify match status using actual API fields
const getMatchStatus = (item) => {
  if (item.matchEnded === true) {
    return "completed";
  }

  if (item.matchStarted === true) {
    return "live";
  }

  if (item.matchStarted === false) {
    return "upcoming";
  }

  const status = (item.status || "").toLowerCase();

  if (
    status.includes("won") ||
    status.includes("drawn") ||
    status.includes("tied") ||
    status.includes("no result") ||
    status.includes("abandoned")
  ) {
    return "completed";
  }

  if (
    status.includes("not started") ||
    status.includes("scheduled") ||
    status.includes("upcoming")
  ) {
    return "upcoming";
  }

  return "upcoming";
};

// Convert overs into legal balls
const getLegalBalls = (overs) => {
  if (overs === undefined || overs === null) return 0;

  const [completedOvers, balls] = String(overs).split(".");

  return (Number(completedOvers) * 6) + Number(balls || 0);
};

// Sync matches from CricketData API
export const syncCurrentMatches = async (req, res) => {
  try {
    const offset = Math.max(0, Number(req.query.offset) || 0);

    // Fetch one page of actual matches
    const result = await fetchAllMatches(offset);

    const matches = result.matches;

    let saved = 0;
    let updated = 0;
    let skipped = 0;

    for (const item of matches) {
      if (!item.id || !item.teams || item.teams.length < 2) {
        skipped++;
        continue;
      }

      const innings = (item.score || []).map((score, index) => ({
        inningsNumber: index + 1,
        battingTeam: score.inning || item.teams[index] || "Unknown",
        score: {
          runs: score.r || 0,
          wickets: score.w || 0,
          legalBalls: getLegalBalls(score.o)
        }
      }));

      const teamAInfo = item.teamInfo?.[0] || {};
      const teamBInfo = item.teamInfo?.[1] || {};

      const matchData = {
        title: item.name,
        provider: "cricketdata",
        providerMatchId: item.id,
        matchType: item.matchType,
        venue: item.venue,
        matchDate: item.dateTimeGMT || item.date,
        seriesName: item.seriesName || "",
        teamA: {
          name: item.teams[0],
          shortName:
            teamAInfo.shortname ||
            item.teams[0].substring(0, 3).toUpperCase()
        },
        teamB: {
          name: item.teams[1],
          shortName:
            teamBInfo.shortname ||
            item.teams[1].substring(0, 3).toUpperCase()
        },
        status: getMatchStatus(item),
        innings,
        currentInnings: Math.min(Math.max(innings.length, 1), 4),
        isDemo: false
      };

      const existing = await Match.findOne({
        provider: "cricketdata",
        providerMatchId: item.id
      });

      await Match.findOneAndUpdate(
        {
          provider: "cricketdata",
          providerMatchId: item.id
        },
        { $set: matchData },
        {
          upsert: true,
          new: true,
          runValidators: true
        }
      );

      if (existing) {
        updated++;
      } else {
        saved++;
      }
    }

    return res.status(200).json({
      message: "Cricket matches synced successfully",
      offset,
      totalFetched: matches.length,
      saved,
      updated,
      skipped,
      apiInfo: result.info
    });

  } catch (error) {
    console.error("Cricket Sync Error:", error.message);

    return res.status(500).json({
      message: "Failed to sync cricket matches",
      error: error.message
    });
  }
};
