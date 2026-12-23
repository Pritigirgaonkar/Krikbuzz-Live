import Match from "../models/Match.js";

// Convert Sportmonks status into our database status
export const getMatchStatus = (item) => {
  const status = String(item.status || "").toLowerCase();

  if (
    status.includes("finished") ||
    status.includes("complete") ||
    status.includes("abandon") ||
    status.includes("cancel") ||
    status.includes("no result")
  ) {
    return "completed";
  }

  if (item.live === true || status.includes("innings") || status === "live") {
    return "live";
  }

  return "upcoming";
};

// Convert overs into legal balls
export const getLegalBalls = (overs) => {
  if (overs === undefined || overs === null) return 0;

  const [completedOvers, balls] = String(overs).split(".");

  return (Number(completedOvers) * 6) + Number(balls || 0);
};

export const validId = (id) => typeof id === "string" &&
  /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id));

export const mapFixture = async (item) => {
  const teamA = item?.localteam;
  const teamB = item?.visitorteam;
  if (!validId(String(item?.id)) ||
      [teamA, teamB].some(team => typeof team?.name !== "string" || !team.name.trim())) {
    return null;
  }

  const innings = (Array.isArray(item.runs) ? item.runs : []).map(
    (score, index) => ({
      inningsNumber: index + 1,
      battingTeam:
        String(score.team_id) === String(item.localteam_id)
          ? teamA.name
          : teamB.name,
      score: {
        runs: Number(score.score) || 0,
        wickets: Number(score.wickets) || 0,
        legalBalls: getLegalBalls(score.overs)
      }
    })
  );

  const matchData = {
    title: item.name || `${teamA.name} vs ${teamB.name}`,
    provider: "sportmonks",
    providerMatchId: String(item.id),
    matchType: item.type || "",
    venue: item.venue?.name || "",
    matchDate: item.starting_at || null,
    seriesName: item.league?.name || item.season?.name || "",

    teamA: {
      name: teamA.name,
      shortName: teamA.code || teamA.name.substring(0, 3).toUpperCase()
    },

    teamB: {
      name: teamB.name,
      shortName: teamB.code || teamB.name.substring(0, 3).toUpperCase()
    },

    status: getMatchStatus(item),
    innings,
    currentInnings: Math.min(Math.max(innings.length, 1), 4),
    isDemo: false
  };
  try {
    await new Match(matchData).validate();
    return matchData;
  } catch (error) {
    if (error.name === "ValidationError") return null;
    throw error;
  }
};

