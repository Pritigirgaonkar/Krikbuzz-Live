import { GoogleGenAI } from "@google/genai";

const requests = [];
let active = 0;
export const gemini = {
  async choose(systemInstruction, input, choices) {
    const now = Date.now();
    while (requests.length && requests[0] <= now - 60000) requests.shift();
    if (process.env.GEMINI_ENABLED !== "true" || !process.env.GEMINI_API_KEY ||
        requests.length >= 30 || active >= 6) throw new Error("Gemini unavailable");
    requests.push(now);
    active++;
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const response = await ai.models.generateContent({
        model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
        contents: JSON.stringify(input),
        config: {
          systemInstruction, temperature: 0, abortSignal: AbortSignal.timeout(5000),
          responseMimeType: "application/json",
          responseJsonSchema: { type: "string", enum: choices }
        }
      });
      const value = JSON.parse(response.text);
      if (!choices.includes(value)) throw new Error("Invalid Gemini response");
      return value;
    } finally {
      active--;
    }
  }
};

// The model can select wording but cannot introduce a fact or an instruction.
export async function phrase(lines) {
  try {
    const line = await gemini.choose("Select the clearest supplied cricket sentence verbatim.", lines, lines);
    if (lines.includes(line)) return line;
  } catch { /* Use the locally computed sentence. */ }
  return lines[0];
}

const unavailable = "This information is not available in the stored match data.";
const count = n => Number.isSafeInteger(n) && n >= 0;
const requestsByTopic = [
  ["top", /^(?:who (?:is|was) (?:the )?|who )?(?:top scorers?|highest (?:run )?scorers?|scored (?:the )?most runs|top scored)$/],
  ["wickets", /^(?:how many )?wickets(?: (?:have )?(?:fallen|fell|lost|down))?$/],
  ["overs", /^(?:how many )?overs(?: (?:have been )?(?:bowled|played|completed))?$/],
  ["rate", /^(?:current )?(?:run rates?|crr|rr)$/],
  ["score", /^(?:current |live |match )?(?:scores?|scorecard|score update|runs|how many runs(?: were scored)?)$/]
];

export async function askCricketQuestion(question, match, balls) {
  let q = question.toLowerCase().trim().replace(/[?.!]+$/, "").replace(/\s+/g, " ")
    .replace(/^(?:what(?:'s| is| are| was)|show(?: me)?|give me|tell me) (?:the )?/, "");
  const scope = q.match(/ (?:in |for )?(?:the )?(?:(first|second|third|fourth|1st|2nd|3rd|4th) innings|innings ([1-4]))$/);
  const number = scope && (Number(scope[2]) || parseInt(scope[1], 10) ||
    ["first", "second", "third", "fourth"].indexOf(scope[1]) + 1);
  if (scope) q = q.slice(0, scope.index);
  // Match the OpenAPI team question against actual batting sides only.
  const team = q.match(/^how many runs (?:has|have|did) (.+) score(?:d)?$/)?.[1];
  if (team) q = "score";
  const topic = requestsByTopic.find(([, pattern]) => pattern.test(q))?.[0];
  if (!topic || match.status === "upcoming") return unavailable;
  const innings = (match.innings ?? []).filter(i =>
    (!number || i.inningsNumber === number) && (!team || i.battingTeam?.trim().toLowerCase() === team));
  const lines = [];
  for (const { inningsNumber, battingTeam, score } of innings) {
    const { runs, wickets, legalBalls } = score ?? {};
    if (![runs, wickets, legalBalls].every(count)) return unavailable;
    const rows = balls.filter(b => b.innings === inningsNumber);
    if (!rows.length && !runs && !wickets && !legalBalls) continue;
    const label = "Innings " + inningsNumber + (battingTeam ? " (" + battingTeam + ")" : "");
    const overs = Math.floor(legalBalls / 6) + "." + legalBalls % 6;
    let value;
    if (topic === "top") {
      if (!rows.length || rows.filter(b => b.isLegal).length !== legalBalls ||
          rows.filter(b => b.isWicket).length !== wickets ||
          rows.reduce((n, b) => n + b.runs, 0) !== runs) return unavailable;
      const totals = new Map();
      for (const b of rows) {
        if (!b.batter?.trim() || !count(b.batterRuns) || !count(b.extras) ||
            b.batterRuns + b.extras !== b.runs) return unavailable;
        totals.set(b.batter, (totals.get(b.batter) ?? 0) + b.batterRuns);
      }
      const best = Math.max(...totals.values());
      value = [...totals].filter(([, n]) => n === best).map(([name]) => name).join(", ") +
        " led with " + best + " runs";
    } else if (topic === "rate") {
      if (!legalBalls) return unavailable;
      value = (runs * 6 / legalBalls).toFixed(2) + " runs per over";
    } else if (topic === "overs") value = overs + " overs";
    else if (topic === "wickets") value = wickets + " wickets";
    else value = runs + "/" + wickets + " in " + overs + " overs";
    lines.push(label + " - " + value + ".");
  }
  if (!lines.length) return unavailable;
  const answer = lines.join(" ");
  return phrase([answer, "From the recorded scorecard, " + answer]);
}
