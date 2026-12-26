import { GoogleGenAI } from "@google/genai";

const requests = [];
let active = 0;
export const gemini = {
  async choose(systemInstruction, input, choices) {
    const now = Date.now();
    while (requests.length && requests[0] <= now - 60000) requests.shift();
    if (process.env.GEMINI_ENABLED !== "true" || !process.env.GEMINI_API_KEY)
      throw new Error("Gemini unavailable");
    if (requests.length >= 15 || active >= 6) {
      console.warn("Gemini local rate limit", requests.length >= 15 ? "minute" : "concurrency");
      throw new Error("Gemini unavailable");
    }
    const signal = AbortSignal.timeout(5000);
    requests.push(now);
    active++;
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const response = await ai.models.generateContent({
        model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
        contents: JSON.stringify(input),
        config: {
          systemInstruction, temperature: 0, abortSignal: signal,
          httpOptions: { retryOptions: { attempts: 1 } },
          responseMimeType: "application/json",
          responseJsonSchema: { type: "string", enum: choices }
        }
      });
      try {
        const value = JSON.parse(response.text);
        if (choices.includes(value)) return value;
      } catch { /* Missing or malformed JSON is never a valid choice. */ }
      console.warn("Gemini invalid response");
    } catch (error) {
      if (signal.aborted || error?.name === "TimeoutError" || error?.name === "AbortError")
        console.warn("Gemini timeout");
      else if (Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599)
        console.warn("Gemini provider HTTP error", error.status);
      else console.warn("Gemini request failed");
      throw new Error("Gemini unavailable");
    } finally {
      active--;
    }
    throw new Error("Invalid Gemini response");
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

const resultQuestion = /^(?:(?:who|which team) (?:won|has won|is the winner|was the winner)|(?:match )?(?:winner|result)|winning margin|margin of (?:victory|win))(?: (?:of |in |for )?(?:the |this )?(?:match|game))?$/;
const marginQuestion = /^(?:by (?:what margin|how much|how many runs|how many wickets) did (?:they|the winning team) win|how (?:much|many (?:runs|wickets)) did (?:they|the winning team) win by)$/;
const differenceQuestion = /^(?:(?:run|score)[ -]difference|difference in (?:runs|scores)|difference|how many runs (?:separated (?:the )?(?:two )?teams|(?:was|were) (?:the )?difference))$/;

function matchResult(q, match) {
  const { innings, matchType, providerStatus, title, seriesName } = match;
  // Sportmonks can retain its live flag after explicitly marking a match finished.
  const finished = match.provider === "sportmonks" && /^finished$/i.test(providerStatus?.trim());
  if (match.status !== "completed" || (match.providerLive && !finished) ||
      !/^(?:t20i?|odi|one day international|list a)$/i.test(matchType?.trim() ?? "") ||
      !/^(?:finished|completed?|tied?)?$/i.test(providerStatus?.trim() ?? "") ||
      /\b(?:d[. /-]*l[. /-]*s?|duckworth|revised target|super over|bowl[ -]?out|abandoned|cancelled|no result)\b/i.test(`${title} ${seriesName}`) ||
      !Array.isArray(innings) || innings.length !== 2) return unavailable;

  const first = innings.find(i => i?.inningsNumber === 1);
  const second = innings.find(i => i?.inningsNumber === 2);
  for (const row of [first, second]) {
    const { runs, wickets, legalBalls } = row?.score ?? {};
    if (!row?.battingTeam?.trim() || ![runs, wickets, legalBalls].every(count) ||
        wickets > 10 || !legalBalls) return unavailable;
  }
  const a = first.battingTeam.trim().toLowerCase();
  const b = second.battingTeam.trim().toLowerCase();
  const teams = [match.teamA, match.teamB].map(team => team?.name?.trim().toLowerCase());
  if (a === b || ((match.teamA || match.teamB) && (!teams.includes(a) || !teams.includes(b))))
    return unavailable;

  const gap = first.score.runs - second.score.runs;
  if ((gap && /^tie/i.test(providerStatus)) || (gap < 0 && second.score.wickets === 10))
    return unavailable;
  const runs = Math.abs(gap) + (Math.abs(gap) === 1 ? " run" : " runs");
  const comparison = q.replace(/ between (?:the )?(?:(?:two|both) )?(?:scores|teams|innings|teams' scores)$/, "")
    .replace(` between ${a} and ${b}`, "").replace(` between ${b} and ${a}`, "");
  if (q !== "difference" && differenceQuestion.test(comparison))
    return `The run difference was ${runs}.`;

  const winner = gap > 0 ? first : second;
  const name = winner.battingTeam.trim().toLowerCase();
  const generic = q.replace("win the match", "win").replace(`did ${name} win`, "did they win");
  const result = q.replace(/ and by (?:how much|what margin|how many runs|how many wickets)$/, "");
  if (!resultQuestion.test(result) && !marginQuestion.test(generic)) return unavailable;
  if (!gap) return "The match was tied.";
  const left = 10 - second.score.wickets;
  const margin = gap > 0 ? runs : left + (left === 1 ? " wicket" : " wickets");
  return `${winner.battingTeam.trim()} won by ${margin}.`;
}

// Match cards and Ask AI use the same local result checks, without a model call.
export function completedResult(match) {
  const result = matchResult("winner", match);
  return result === unavailable ? undefined : result;
}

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
  if (match.status === "upcoming") return unavailable;
  if (!topic) return scope ? unavailable : matchResult(q, match);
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
