// A complete provider snapshot must reconcile before any database write.
export class DeliveryError extends Error {}

function requireData(valid, message) {
  if (!valid) throw new DeliveryError(message);
}

const count = n => Number.isSafeInteger(n) && n >= 0;
const dismissals = [
  [/catch out/i, "caught"], [/bowled/i, "bowled"], [/run out/i, "run-out"],
  [/lbw/i, "lbw"], [/stump out/i, "stumped"], [/hit wicket/i, "hit-wicket"]
];

export function mapScore(score) {
  requireData(score && typeof score.name === "string" && score.name.trim() &&
    typeof score.ball === "boolean" && typeof score.is_wicket === "boolean",
    "Missing score classification");
  const { name, runs, bye, leg_bye: leg, noball, noball_runs: nb } = score;
  const wide = /\bwides?\b/i.test(name);
  const noBall = /^(\d+)\s*(?:no balls?|nb)\b/i.exec(name);
  requireData([runs, bye, leg, nb].every(count) && [0, 1].includes(noball) &&
    (noBall ? noball === 1 && nb === Number(noBall[1]) && nb > 0 : !noball && !nb) &&
    score.ball === !wide && !(wide && (nb || bye || leg || !runs)) &&
    !(bye && leg) && !/\bpen(?:alty)?\b|leg byes? \+ 4/i.test(name),
    "Unsupported or inconsistent extra fields");

  // Wides and no-ball penalties are already in runs. Ordinary byes are not.
  const batterRuns = wide ? 0 : runs - nb;
  requireData(batterRuns >= 0 && (!(bye || leg) || !batterRuns), "Ambiguous batter runs");
  const extras = wide ? runs : nb + bye + leg;
  const extraType = wide ? "wide" : nb ? "no-ball" : bye ? "bye" : leg ? "leg-bye" : "none";
  const wicketType = score.is_wicket
    ? dismissals.find(([pattern]) => pattern.test(name))?.[1] ?? "other" : null;
  return {
    runs: batterRuns + extras, batterRuns, extras, extraType,
    isLegal: score.ball && !noball, isWicket: score.is_wicket, wicketType
  };
}

function legalCount(overs) {
  const parts = /^(\d+)(?:\.([0-5]))?$/.exec(String(overs));
  requireData(parts, "Invalid innings overs");
  return Number(parts[1]) * 6 + Number(parts[2] || 0);
}

export function mapDeliveries(match, fixture, { live = false } = {}) {
  const partial = live && match.status === "live";
  const { balls, runs } = fixture;
  const scoreboards = fixture.scoreboards ?? [];
  const batting = fixture.batting ?? [];
  requireData(String(fixture.id) === match.providerMatchId &&
    [balls, runs].every(a => Array.isArray(a) && a.length) &&
    [scoreboards, batting].every(a => Array.isArray(a) && (partial || a.length)) &&
    runs.length === match.innings.length, "Missing or mismatched fixture data");

  const ids = new Set();
  const rows = [];
  const totals = [];
  for (let innings = 1; innings <= runs.length; innings++) {
    const label = "S" + innings;
    const official = runs.find(r => r.inning === innings);
    const stored = match.innings.find(r => r.inningsNumber === innings);
    const extra = scoreboards.find(s => s.scoreboard === label && s.type === "extra");
    const card = scoreboards.find(s => s.scoreboard === label && s.type === "total");
    requireData(official && stored && (partial || (extra && card)) &&
      (!extra || (extra.penalty === 0 && extra.team_id === official.team_id)) &&
      (!card || card.team_id === official.team_id),
      "Missing or unsupported innings scorecard");
    const sum = { innings, deliveries: 0, runs: 0, wickets: 0, legalBalls: 0, extras: 0 };
    const breakdown = { wide: 0, noball_runs: 0, noball_balls: 0, bye: 0, leg_bye: 0 };
    const batters = new Map();

    // Sort by cricket position. Illegal deliveries precede the legal ball at
    // that position. Preserve provider order between multiple illegal balls.
    const events = balls.filter(b => b.scoreboard === label)
      .sort((a, b) => a.ball - b.ball ||
        Number(Boolean(a.score?.ball && !a.score.noball)) -
        Number(Boolean(b.score?.ball && !b.score.noball)));
    for (const b of events) {
      const over = Math.floor(sum.legalBalls / 6);
      const ballInOver = String(sum.legalBalls % 6 + 1);
      requireData(b.fixture_id === fixture.id && b.team_id === official.team_id &&
        count(b.id) && b.id > 0 && !ids.has(b.id) &&
        String(b.ball) === over + "." + ballInOver, "Duplicate, missing or misplaced delivery");
      ids.add(b.id);
      const batter = b.batsman?.fullname?.trim();
      const bowler = b.bowler?.fullname?.trim();
      requireData(batter && bowler && b.batsman_id, "Missing delivery player");
      const mapped = mapScore(b.score);
      const commentary = typeof b.commentary === "string" && b.commentary.trim() ||
        bowler + " to " + batter + " ? " + b.score.name.trim();
      rows.push({
        match: match._id, providerBallId: b.id, seq: rows.length + 1, innings,
        over, ballInOver, batter, bowler, ...mapped, commentary
      });
      sum.deliveries++;
      sum.runs += mapped.runs;
      sum.extras += mapped.extras;
      sum.legalBalls += Number(mapped.isLegal);
      sum.wickets += Number(mapped.isWicket);
      if (mapped.extraType === "wide") breakdown.wide += mapped.extras;
      breakdown.noball_balls += b.score.noball;
      for (const key of ["noball_runs", "bye", "leg_bye"]) breakdown[key] += b.score[key];
      batters.set(b.batsman_id, (batters.get(b.batsman_id) || 0) + mapped.batterRuns);
    }
    const players = batting.filter(p => p.scoreboard === label);
    requireData((partial || players.length) && players.every(p => (batters.get(p.player_id) ?? 0) === p.score) &&
      (partial || players.reduce((n, p) => n + p.score, 0) === sum.runs - sum.extras) &&
      // Sportmonks can leave the no-ball count at zero despite reporting the
      // penalties. Accept that only for a complete card with one run per no-ball.
      (!extra || Object.keys(breakdown).every(k => breakdown[k] === extra[k] ||
        (k === "noball_balls" && !partial && extra.noball_balls === 0 &&
          breakdown.noball_balls === extra.noball_runs))) &&
      (!card || (sum.runs === card.total && sum.wickets === card.wickets &&
        sum.legalBalls === legalCount(card.overs))) &&
      sum.runs === official.score && sum.wickets === official.wickets &&
      sum.legalBalls === legalCount(official.overs) &&
      ["runs", "wickets", "legalBalls"].every(k => sum[k] === stored.score[k]),
      "Innings " + innings + " failed score reconciliation");
    totals.push(sum);
  }
  requireData(rows.length === balls.length, "Unrecognized innings");
  return { rows, totals };
}
