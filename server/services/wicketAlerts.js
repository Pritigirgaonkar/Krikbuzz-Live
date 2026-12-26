import webpush from "web-push";
import WicketAlert from "../models/WicketAlert.js";
import Match from "../models/Match.js";
import Ball from "../models/Ball.js";

export function vapidConfig() {
  const { VAPID_SUBJECT: subject, VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = process.env;
  return subject && publicKey && privateKey ? { subject, publicKey, privateKey } : null;
}

// Never let a caller turn push delivery into a request to an arbitrary host.
export function validEndpoint(value) {
  if (typeof value !== "string" || value.length > 2048 || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.href === value && url.protocol === "https:" && !url.port && !url.username &&
    !url.password && !url.hash && url.pathname.length > 1 &&
    /^(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)?push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(url.hostname);
}

function payload(match, ball, score) {
  const inning = (score?.innings ?? match.innings).find(i => i.inningsNumber === ball.innings);
  const total = inning?.score;
  const details = [
    ball.batter && "Batter: " + ball.batter,
    ball.wicketType && ball.wicketType !== "other" && ball.wicketType,
    Number.isInteger(total?.runs) && Number.isInteger(total.wickets) &&
      `Latest: ${inning.battingTeam} ${total.runs}/${total.wickets}`
  ].filter(Boolean);
  return JSON.stringify({
    title: (match.isDemo ? "Demo wicket" : "Wicket") + " · " + match.title,
    body: details.join(" · ") || "Wicket in innings " + ball.innings,
    matchId: match.isDemo ? "demo" : String(match._id),
    tag: `wicket-${match._id}-${ball.seq}`
  });
}

export async function sendWickets(matchId, inserted, score, vapidDetails) {
  for (const ball of inserted) {
    if (ball.isWicket !== true) continue;
    // Claim on the immutable sequence, without changing delivery sync timestamps.
    const claim = await Ball.updateOne({
      match: matchId, seq: ball.seq, isWicket: true, wicketPushClaimed: { $ne: true }
    }, { $set: { wicketPushClaimed: true } }, { timestamps: false });
    if (!claim.modifiedCount) continue;
    const subscriptions = await WicketAlert.find({ match: matchId }).lean();
    if (!subscriptions.length) continue;
    const match = await Match.findById(matchId).select("title isDemo innings").lean();
    if (!match) continue;
    const message = payload(match, ball, score);
    for (let i = 0; i < subscriptions.length; i += 20) {
      await Promise.all(subscriptions.slice(i, i + 20).map(async ({ endpoint, keys }) => {
        if (!validEndpoint(endpoint)) return;
        try {
          await webpush.sendNotification({ endpoint, keys }, message, { vapidDetails, TTL: 120, timeout: 8000 });
        } catch (error) {
          if ([404, 410].includes(error.statusCode)) await WicketAlert.deleteMany({ endpoint });
          else console.warn("Wicket notification failed");
        }
      }));
    }
  }
}

export function queueWickets(matchId, { inserted, score }) {
  const config = vapidConfig();
  if (!config || !inserted.some(b => b.isWicket)) return;
  setImmediate(() => sendWickets(matchId, inserted, score, config)
    .catch(() => console.warn("Wicket alert processing failed")));
}
