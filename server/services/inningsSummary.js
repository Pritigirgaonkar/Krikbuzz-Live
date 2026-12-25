import Match from "../models/Match.js";
import { gemini } from "./aiService.js";
import { publishSummary } from "./websocketService.js";

export function localSummary({ inningsNumber, battingTeam, score }) {
  const { runs, wickets, legalBalls } = score ?? {};
  if (!battingTeam || ![runs, wickets, legalBalls].every(n => Number.isSafeInteger(n) && n >= 0) ||
      wickets > 10 || !legalBalls) return;
  return {
    inningsNumber, source: "local",
    fingerprint: JSON.stringify([battingTeam, runs, wickets, legalBalls]),
    highlights: [
      `${battingTeam} scored ${runs} ${runs === 1 ? "run" : "runs"}.`,
      `${wickets} ${wickets === 1 ? "wicket" : "wickets"} fell.`,
      `Run rate: ${(runs * 6 / legalBalls).toFixed(2)} across ${Math.floor(legalBalls / 6)}.${legalBalls % 6} overs.`
    ]
  };
}

export async function summarizeReal(match) {
  if (match.isDemo || match.status === "upcoming") return;
  const ended = match.status === "completed" || /^innings[ _-]break$/i.test(match.providerStatus);
  for (const row of match.innings ?? []) {
    const n = row.inningsNumber;
    if (n > match.currentInnings || (n === match.currentInnings && !ended)) continue;
    const local = localSummary(row);
    const key = String(n);
    if (!local || (match.summaries?.get?.(key) ?? match.summaries?.[key])?.fingerprint === local.fingerprint) continue;
    const path = "summaries." + key;
    const { runs, wickets, legalBalls } = row.score;
    try {
      // Persist a usable fallback and claim this score atomically before spending quota.
      const claim = await Match.updateOne({
        _id: match._id, [path + ".fingerprint"]: { $ne: local.fingerprint },
        innings: { $elemMatch: { inningsNumber: n, battingTeam: row.battingTeam,
          "score.runs": runs, "score.wickets": wickets, "score.legalBalls": legalBalls } }
      }, { $set: { [path]: local } }, { timestamps: false });
      if (!claim.modifiedCount) continue;
      let summary = local;
      const options = [local.highlights, [
        `${row.battingTeam} finished on ${runs}/${wickets}.`,
        `The innings lasted ${legalBalls} legal deliveries.`,
        `Scoring pace averaged ${(runs * 6 / legalBalls).toFixed(2)} runs per over.`
      ]];
      const choices = options.map(lines => JSON.stringify(lines));
      const choice = await gemini.choose("Select the clearest three-highlight innings recap verbatim.",
        options, choices).catch(() => null);
      if (choices.includes(choice)) {
        summary = { ...local, source: "gemini", highlights: options[choices.indexOf(choice)] };
        const saved = await Match.updateOne({ _id: match._id, [path + ".fingerprint"]: local.fingerprint },
          { $set: { [path]: summary } }, { timestamps: false });
        if (!saved.modifiedCount) continue;
      }
      publishSummary(match._id, summary);
    } catch { console.warn("Innings summary storage unavailable"); }
  }
}
