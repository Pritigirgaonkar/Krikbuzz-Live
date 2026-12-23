import Match from "../models/Match.js";

// Convert Sportmonks status into our database status
export const getMatchStatus = (item) => {
  const status = String(item.status ?? "").trim().toLowerCase().replace(/[_ -]+/g, " ");
  if (/^(finished|completed?|abandoned|cancelled|canceled|no result|drawn?|tied?)$/.test(status))
    return "completed";
  if (/^(ns|not started|scheduled|upcoming|fixture)$/.test(status)) return "upcoming";
  if (/^(postponed|delayed|suspended|interrupted)$/.test(status)) return null;
  if ((!status && item.live === true) || /^(live|in progress|innings break|(?:1st|2nd|3rd|4th|first|second|third|fourth) innings)$/.test(status))
    return "live";
  return null;
};

function mapTeam(team, fixtureTeamId) {
  const id = String(team.id ?? fixtureTeamId);
  const result = {
    name: team.name,
    shortName: team.code || team.name.substring(0, 3).toUpperCase()
  };
  if (validId(id)) result.providerTeamId = id;
  // Retain only public asset locations, never signed URLs or query parameters.
  if (typeof team.image_path === "string" && /^https:\/\/([a-z0-9-]+\.)*sportmonks\.com\/[\w./-]+$/i.test(team.image_path))
    result.imagePath = team.image_path;
  return result;
}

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

  const status = getMatchStatus(item);
  if (!status) return null;
  // Do not turn old schedules into results or import them as new fixtures.
  if (status === "upcoming" && !(Date.parse(item.starting_at) > Date.now())) return null;
  const runs = Array.isArray(item.runs) ? item.runs : [];
  const home = String(item.localteam_id ?? teamA.id);
  const away = String(item.visitorteam_id ?? teamB.id);
  if (runs.some(row => !row || !validId(String(row.team_id)) ||
      ![home, away].includes(String(row.team_id)) ||
      [row.score, row.wickets].some(value => !/^\d+$/.test(String(value))))) return null;
  const innings = runs.map(
    (score, index) => ({
      inningsNumber: index + 1,
      battingTeam:
        String(score.team_id) === home
          ? teamA.name
          : teamB.name,
      score: {
        runs: Number(score.score),
        wickets: Number(score.wickets),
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

    teamA: mapTeam(teamA, item.localteam_id),
    teamB: mapTeam(teamB, item.visitorteam_id),
    providerStatus: String(item.status ?? "").trim(),
    providerLive: item.live === true,
    status,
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

