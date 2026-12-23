
import Match from "../models/Match.js";
import Ball from "../models/Ball.js";
import { lockMatch, SequenceConflict } from "./deliveryStorage.js";
import { settlePredictions } from "./predictionScoringService.js";
import { emitToMatch, publishSettlements } from "./websocketService.js";

const activeSimulations = new Map();

const MAX_OVERS = 20;
const MAX_WICKETS = 10;

const stopSimulation = (matchId) => {
  const simulation = activeSimulations.get(matchId);

  if (simulation?.interval) {
    clearInterval(simulation.interval);
  }

  activeSimulations.delete(matchId);
};

// All demo writes share the match guard used by prediction submission.
const generateDelivery = async (matchId) => {
  const result = await Match.db.transaction(async session => {
    const match = await lockMatch({
      _id: matchId, isDemo: true, provider: { $ne: "sportmonks" },
      status: { $ne: "completed" }
    }, session);
    const innings = match.currentInnings;
    let current = match.innings.find(row => row.inningsNumber === innings);
    if (!current) {
      match.innings.push({
        inningsNumber: innings,
        battingTeam: innings === 1 ? match.teamA.name : match.teamB.name
      });
      current = match.innings.at(-1);
    }

    const balls = await Ball.find({ match: matchId, innings }).session(session).lean();
    let legal = balls.filter(b => b.isLegal).length;
    let wickets = balls.filter(b => b.isWicket).length;
    let runs = balls.reduce((sum, b) => sum + b.runs, 0);
    const target = innings === 2 ? match.innings.find(i => i.inningsNumber === 1)?.score.runs : null;
    const ended = () => wickets >= MAX_WICKETS || legal >= MAX_OVERS * 6 ||
      (target != null && runs > target);
    let savedBall;
    if (!ended()) {
      const last = await Ball.findOne({ match: matchId }).sort({ seq: -1 }).session(session);
      const options = [0, 1, 1, 2, 2, 3, 4, 4, 6];
      const isWicket = Math.random() < 0.05;
      const value = isWicket ? 0 : options[Math.floor(Math.random() * options.length)];
      const commentary = isWicket ? "OUT! A wicket has fallen." :
        value === 6 ? "SIX! What a big hit!" : value === 4 ? "FOUR! Excellent boundary!" :
        value + (value === 1 ? " run scored." : " runs scored.");
      savedBall = await new Ball({
        match: matchId, seq: (last?.seq ?? 0) + 1, innings,
        over: Math.floor(legal / 6), ballInOver: String(legal % 6 + 1),
        batter: "Demo Batter", bowler: "Demo Bowler", runs: value, batterRuns: value,
        isLegal: true, isWicket, wicketType: isWicket ? "bowled" : null, commentary
      }).save({ session });
      legal++;
      wickets += Number(isWicket);
      runs += value;
    }

    current.score = { runs, wickets, legalBalls: legal };
    match.status = "live";
    if (ended()) {
      if (innings === 1) {
        match.currentInnings = 2;
        match.innings.push({ inningsNumber: 2, battingTeam: match.teamB.name });
      } else {
        match.status = "completed";
      }
    }
    await match.save({ session });
    const settlements = await settlePredictions(match, session);
    return { match, savedBall, innings, score: current.score, settlements };
  });

  const { match, savedBall, innings, score, settlements } = result;
  const room = String(matchId);
  if (savedBall) emitToMatch(room, "ballUpdate", savedBall);
  emitToMatch(room, "scoreUpdate", { matchId, innings, score, status: match.status });
  if (match.currentInnings !== innings) {
    emitToMatch(room, "inningsUpdate", { matchId, currentInnings: match.currentInnings, innings: match.innings });
  }
  if (match.status === "completed") {
    stopSimulation(matchId);
    emitToMatch(room, "matchCompleted", { matchId, status: match.status, innings: match.innings });
  }
  publishSettlements(matchId, settlements);
};

// Start match simulation
export const startMatchSimulation = async (matchId) => {
  const match = await Match.findById(matchId);

  if (!match) {
    throw new Error("Match not found.");
  }

  if (!match.isDemo || match.provider === "sportmonks") {
    throw new Error("Simulation requires a demo match.");
  }

  if (match.status === "completed") {
    throw new Error("This match is already completed.");
  }

  if (activeSimulations.has(matchId)) {
    return false;
  }

  const simulation = {
    interval: null,
    isProcessing: false
  };

  activeSimulations.set(matchId, simulation);

  const runStep = async () => {
    if (simulation.isProcessing) return;

    simulation.isProcessing = true;

    try {
      await generateDelivery(matchId);
    } catch (error) {
      if (error instanceof SequenceConflict) stopSimulation(matchId);
      console.error("Simulation delivery error:", error.name);
    } finally {
      simulation.isProcessing = false;
    }
  };

  // Generate first delivery immediately
  await runStep();

  // Continue every 3 seconds
  if (activeSimulations.has(matchId)) {
    simulation.interval = setInterval(runStep, 3000);
  }

  return true;
};
