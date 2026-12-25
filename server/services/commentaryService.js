import { phrase } from "./aiService.js";

const cache = new Map();
const queue = [];
let active = 0;
const clean = text => String(text ?? "").replace(/\s+/g, " ").trim();
const key = (match, b) => String(match) + ":" + b.seq;
const signature = b => JSON.stringify([b.innings, b.over, b.ballInOver, b.batter, b.bowler,
  b.runs, b.batterRuns, b.extras, b.extraType, b.isLegal, b.isWicket, b.wicketType]);

function options(b) {
  const players = clean(b.bowler) && clean(b.batter) ?
    clean(b.bowler) + " to " + clean(b.batter) : "Delivery";
  const details = [b.runs + (b.runs === 1 ? " run" : " runs")];
  if (b.extras) details.push(b.extras + (b.extras === 1 ? " extra" : " extras") +
    (b.extraType && b.extraType !== "none" ? " (" + clean(b.extraType) + ")" : ""));
  if (b.isWicket) details.push("wicket" +
    (b.wicketType && b.wicketType !== "other" ? " (" + clean(b.wicketType) + ")" : ""));
  const outcome = details.join(", ");
  const pairing = players === "Delivery" ? "" : " (" + players + ")";
  return [players + " - " + outcome + ".", outcome + " from this delivery" + pairing + "."];
}

export function replayCommentary(match, ball) {
  const entry = cache.get(key(match, ball));
  return entry?.signature === signature(ball) ? entry.line : ball.commentary;
}

function drain() {
  while (active < 2 && queue.length) {
    const job = queue.shift();
    if (cache.get(job.id) !== job.entry) continue;
    active++;
    phrase(job.lines).then(job.finish, () => job.finish(job.lines[0]))
      .catch(() => console.warn("Commentary notification failed"))
      .finally(() => { active--; setImmediate(drain); });
  }
}

export function queueCommentary(match, ball, publish, isDemo = false) {
  if (!Number.isSafeInteger(ball.seq) || !Number.isSafeInteger(ball.runs) || ball.runs < 0) return;
  const id = key(match, ball);
  const version = signature(ball);
  if (cache.get(id)?.signature === version) return;
  const lines = options(ball);
  const entry = { signature: version, line: lines[0] };
  cache.delete(id);
  cache.set(id, entry);
  if (cache.size > 5000) cache.delete(cache.keys().next().value);

  const finish = line => {
    if (cache.get(id) !== entry) return;
    entry.line = line;
    publish({ matchId: String(match), seq: ball.seq, commentary: line });
  };
  if (isDemo || queue.length >= 250) {
    setImmediate(() => finish(lines[0]));
    return;
  }
  queue.push({ id, entry, lines, finish });
  if (queue.length === 1) setImmediate(drain);
}
