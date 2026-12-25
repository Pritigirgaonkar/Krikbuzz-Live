import { randomUUID } from "node:crypto";

import Match from "../models/Match.js";
import Ball from "../models/Ball.js";
import { lockMatch, SequenceConflict } from "./deliveryStorage.js";
import { settlePredictions } from "./predictionScoringService.js";
import { publishCommit, publishSummary, sharedHub } from "./websocketService.js";
import { localSummary } from "./inningsSummary.js";
import { publicBall } from "./ballReplay.js";
import { cycleBalls, demoFilter, findMatch, overs } from "./demo.js";

const active = new Map();
const owner = randomUUID();
export const designated = () => (!sharedHub() || sharedHub().worker) &&
  (process.env.NODE_ENV !== "production" || process.env.DEMO_WORKER === "true");
class LeaseBusy extends Error {}
let closing = false;
const period = 3000;

export function outcome(random = Math.random) {
  const roll = random();
  const extraType = roll < .04 ? "wide" : roll < .08 ? "no-ball" : "none";
  const isLegal = extraType === "none";
  const isWicket = isLegal && roll < .13;
  const options = [0, 1, 1, 2, 2, 3, 4, 4, 6];
  const batterRuns = isWicket || extraType === "wide" ? 0 : options[Math.floor(random() * options.length)];
  const extras = Number(!isLegal);
  const runs = batterRuns + extras;
  const commentary = isWicket ? "OUT! Bowled." :
    (isLegal ? "" : extraType + ", ") + runs + (runs === 1 ? " run." : " runs.");
  return { extraType, extras, batterRuns, runs, isLegal, isWicket,
    wicketType: isWicket ? "bowled" : null, commentary };
}

export async function generateDelivery(matchId, random) {
  const commit = await Match.db.transaction(async session => {
    const match = await lockMatch({ _id: matchId, ...demoFilter }, session);
    // Compare and renew under the same transaction lock as the next sequence.
    if (match.demoOwner !== owner && match.demoLeaseUntil > new Date()) throw new LeaseBusy();
    match.demoOwner = owner;
    match.demoLeaseUntil = new Date(Date.now() + 10000);
    const last = await Ball.findOne({ match: matchId }).sort({ seq: -1 }).session(session);
    const seq = (last?.seq ?? 0) + 1;
    if (!Number.isSafeInteger(seq)) throw new SequenceConflict("Sequence exhausted");
    if (match.status === "completed") {
      match.demoCycle = (match.demoCycle ?? 0) + 1;
      match.demoStart = seq;
      match.currentInnings = 1;
      match.innings = [];
      match.summaries = undefined;
    }
    match.status = "live";
    const innings = match.currentInnings;
    const rows = await Ball.find({ match: matchId, innings, ...cycleBalls(match) })
      .select("runs isLegal isWicket").session(session).lean();
    const legal = rows.filter(b => b.isLegal).length;
    const wickets = rows.filter(b => b.isWicket).length;
    const runs = rows.reduce((sum, b) => sum + b.runs, 0);
    const target = innings === 2 ? match.innings.find(i => i.inningsNumber === 1)?.score.runs : null;
    const ended = s => s.wickets >= 10 || s.legalBalls >= overs * 6 ||
      (target != null && s.runs > target);
    const score = { runs, wickets, legalBalls: legal };
    const inserted = [];
    if (!ended(score)) {
      const result = outcome(random);
      const ball = await new Ball({
        match: matchId, seq, innings, over: Math.floor(legal / 6),
        ballInOver: String(legal % 6 + 1), batter: "Demo Batter", bowler: "Demo Bowler", ...result
      }).save({ session });
      inserted.push(publicBall(ball));
      score.runs += result.runs;
      score.legalBalls += Number(result.isLegal);
      score.wickets += Number(result.isWicket);
    }
    const current = match.innings.find(i => i.inningsNumber === innings);
    if (current) current.score = score;
    else match.innings.push({ inningsNumber: innings,
      battingTeam: innings === 1 ? match.teamA.name : match.teamB.name, score });
    const transition = ended(score) && innings === 1;
    const finished = ended(score) && innings === 2;
    if (transition) {
      match.currentInnings = 2;
      if (!match.innings.some(i => i.inningsNumber === 2))
        match.innings.push({ inningsNumber: 2, battingTeam: match.teamB.name });
    }
    if (finished) match.status = "completed";
    const summary = (transition || finished) && localSummary(match.innings.find(i => i.inningsNumber === innings));
    if (summary) match.set("summaries." + innings, summary);
    await match.save({ session });
    const settlements = await settlePredictions(match, session);
    return { inserted, corrected: [], transition, finished, settlements, summary,
      score: { currentInnings: match.currentInnings, innings: match.innings,
        status: match.status, demoCycle: match.demoCycle ?? 0 } };
  });
  publishCommit(matchId, { ...commit, isDemo: true });
  if (commit.summary) publishSummary(matchId, commit.summary);
  return commit;
}

export async function startMatchSimulation(matchId, automatic = false) {
  if (!designated()) return false;
  const match = await Match.findById(matchId);
  if (!match?.isDemo || match.provider === "sportmonks") throw new Error("Demo match required");
  const id = String(match._id);
  if (closing || active.has(id)) return false;
  const state = { starting: true };
  active.set(id, state);
  function tick() {
    if (state.running || closing) return;
    state.running = generateDelivery(id).catch(error => {
      if (error instanceof LeaseBusy && automatic) return;
      if (error instanceof SequenceConflict || error instanceof LeaseBusy || state.starting) {
        state.failure = error;
        clearInterval(state.timer);
        active.delete(id);
      }
      if (!(error instanceof LeaseBusy)) console.error("Simulation delivery failed", error.name);
    }).finally(() => { state.running = null; });
  }
  state.timer = setInterval(tick, period);
  tick();
  await state.running;
  state.starting = false;
  if (state.failure && !(state.failure instanceof LeaseBusy || state.failure instanceof SequenceConflict))
    throw state.failure;
  return active.has(id);
}

export async function startDemo() {
  if (closing || !designated()) return false;
  // Reuse legacy demos. The provider pair has an existing unique index.
  const match = await findMatch("demo") ?? await Match.findOneAndUpdate(
    { provider: "simulation", providerMatchId: "demo", isDemo: true },
    { $setOnInsert: { title: "Stars vs Kings", matchType: "T20",
      teamA: { name: "Stars", shortName: "STA" }, teamB: { name: "Kings", shortName: "KIN" } } },
    { upsert: true, returnDocument: "after", runValidators: true });
  return startMatchSimulation(match._id, true);
}

export async function stopSimulations() {
  closing = true;
  for (const state of active.values()) clearInterval(state.timer);
  await Promise.all([...active.values()].map(state => state.running));
  active.clear();
}
