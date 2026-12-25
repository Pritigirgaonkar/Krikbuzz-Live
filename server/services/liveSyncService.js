import { setTimeout as pause } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import Ball from "../models/Ball.js";
import Match from "../models/Match.js";
import { discoverLive, fetchMatchDeliveries } from "./cricketApiService.js";
import { mapFixture, validId, getMatchStatus } from "./fixtureMapper.js";
import { mapDeliveries, DeliveryError } from "./deliveryMapper.js";
import { storeDeliveries, SequenceConflict } from "./deliveryStorage.js";
import { summarizeReal } from "./inningsSummary.js";

const filter = { provider: "sportmonks", isDemo: false };
const scoreOf = ({ status, currentInnings, innings }) => ({ status, currentInnings, innings });

export async function syncLiveFixture(id, request, signal) {
  const prior = await Match.findOne({ ...filter, providerMatchId: id }).lean();
  if (prior?.status === "completed") {
    void summarizeReal(prior);
    return "completed";
  }
  const matchId = prior?._id ?? new Match()._id;
  const baseline = prior
    ? await Ball.find({ match: matchId }).select("_id updatedAt").sort({ seq: 1 }).lean()
    : [];
  const fixture = await request(() => fetchMatchDeliveries(id, signal));
  if (!fixture || String(fixture.id) !== id) throw new DeliveryError("Missing fixture");
  const status = getMatchStatus(fixture);
  if (!status || status === "upcoming") return "pending";

  // Never infer a batting side from an unknown team or from array order.
  if (!fixture.localteam_id || !fixture.visitorteam_id || !Array.isArray(fixture.runs) || fixture.runs.some(r =>
    ![fixture.localteam_id, fixture.visitorteam_id].includes(r.team_id))) {
    throw new DeliveryError("Missing team or innings");
  }
  const data = await mapFixture({ ...fixture, runs: [...fixture.runs].sort((a,b) => a.inning - b.inning) });
  if (!data) throw new DeliveryError("Incomplete fixture");
  const live = status === "live";
  let rows = [];
  if (fixture.balls?.length) {
    rows = mapDeliveries({ ...data, _id: matchId }, fixture, { live }).rows;
  } else if (!live || baseline.length || fixture.runs.some(r =>
    r.score !== 0 || r.wickets !== 0 || Number(r.overs) !== 0)) {
    throw new DeliveryError("Waiting for full deliveries");
  }

  const score = scoreOf(data);
  // An innings break or a team metadata correction can leave the score unchanged.
  const changed = !prior || !isDeepStrictEqual(scoreOf(prior), score) ||
    ["providerStatus", "providerLive", "teamA", "teamB", "matchType"].some(
      key => !isDeepStrictEqual(prior[key], data[key])
    );
  signal.throwIfAborted();
  const saveScore = async session => {
    signal.throwIfAborted();
    if (!changed) return;
    if (prior) {
      const result = await Match.updateOne(
        { _id: matchId, ...filter, providerMatchId: id, updatedAt: prior.updatedAt },
        { $set: data }, { session, runValidators: true }
      );
      if (!result.matchedCount) throw new SequenceConflict("Fixture changed during fetch");
    } else {
      await new Match({ ...data, _id: matchId }).save({ session });
    }
    return { score, transition: prior && prior.currentInnings !== score.currentInnings,
      finished: status === "completed" };
  };
  try {
    await storeDeliveries(matchId, rows, baseline, saveScore);
  } catch (error) {
    // A simultaneous submission may have won the match write. Retry with a fresh snapshot.
    if (error.code !== 112 && !error.hasErrorLabel?.("TransientTransactionError")) throw error;
    signal.throwIfAborted();
    await storeDeliveries(matchId, rows, baseline, saveScore);
  }
  void summarizeReal({ ...data, _id: matchId, summaries: prior?.summaries });
  return status;
}

// One process owns polling. Count every attempt, including retries, in a rolling hour.
export function createLiveWorker({
  interval = 60000, budget = 120, discover = discoverLive, sync = syncLiveFixture,
  // Recover recent streams on restart, without polling historical stale imports.
  active = () => Match.find({ ...filter, status: "live",
    matchDate: { $gte: new Date(now() - 7 * 86400000), $lte: new Date(now()) }
  }).distinct("providerMatchId"),
  sleep = pause, now = Date.now
} = {}) {
  if (!Number.isSafeInteger(interval) || interval < 10000 || interval > 3600000 ||
      !Number.isSafeInteger(budget) || budget < 2 || budget > 150) {
    throw new Error("Invalid live polling configuration");
  }
  const abort = new AbortController();
  const { signal } = abort;
  const attempts = [];
  const pending = new Set();
  const done = new Set();
  let running, timer, started = false, until = 0, delay = interval, failures = 0;
  let lastSuccess = null, lastCheck = null, failed = false, notify;
  let verified = new Set();

  function status() {
    const reference = verified.size ? lastCheck : lastSuccess;
    const stale = reference !== null && now() - reference > delay * 2 + 10000;
    const state = !started || signal.aborted ? "disabled" : stale ? "stale" : failed && verified.size ? "partial" :
      failed ? "unavailable" : lastSuccess === null ? "starting" : "ready";
    return { state, lastSuccess: lastSuccess === null ? null : new Date(lastSuccess).toISOString(),
      activeIds: ["ready", "partial"].includes(state) ? [...verified] : [] };
  }

  async function request(call) {
    for (let retry = 0; ; retry++) {
      signal.throwIfAborted();
      const time = now();
      while (attempts.length && attempts[0] <= time - 3600000) attempts.shift();
      if (attempts.length >= budget) until = Math.max(until, attempts[0] + 3600000);
      if (time < until) throw new Error("Provider cooldown");
      attempts.push(time);
      try {
        return await call();
      } catch (error) {
        if (error.status === 429) {
          until = now() + (error.retryMs || 3600000);
          throw error;
        }
        if (signal.aborted || retry >= 2 ||
            !(error.status >= 500 || error.status === 408 ||
              error.name === "TimeoutError" || error instanceof TypeError)) throw error;
        await sleep(500 * 2 ** retry, undefined, { signal });
      }
    }
  }

  async function cycle() {
    const result = { totalLiveMatches: 0, updated: 0, skipped: 0 };
    if (attempts.length >= budget) until = Math.max(until, attempts[0] + 3600000);
    if (now() < until || signal.aborted) {
      failed = true;
      verified.clear();
      return result;
    }
    const list = await request(() => discover(signal));
    if (!Array.isArray(list) || list.some(f => !validId(String(f?.id)))) throw new Error("Invalid discovery");
    const live = new Set();
    result.totalLiveMatches = list.length;
    // Continue following matches that disappear from livescores until a final commit.
    const ids = new Set([...await active(), ...list.map(f => String(f.id))]);
    for (const id of done) if (!ids.has(id)) done.delete(id);
    for (const id of ids) if (validId(id) && !done.has(id)) pending.add(id);
    delay = Math.max(interval, Math.ceil((1 + pending.size) * 3600000 / budget));
    for (const id of [...pending]) {
      if (signal.aborted || now() < until || attempts.length >= budget) {
        result.skipped++;
        break;
      }
      // Rotate so quota exhaustion cannot starve fixtures later in the queue.
      pending.delete(id);
      pending.add(id);
      try {
        const state = await sync(id, request, signal);
        if (state === "completed") {
          pending.delete(id);
          done.add(id);
        }
        if (state === "live") live.add(id);
        if (state === "pending") {
          pending.delete(id);
          result.skipped++;
        }
        else result.updated++;
      } catch (error) {
        result.skipped++;
        if (!signal.aborted) console.warn("Live fixture deferred", id, error.name);
      }
    }
    failed = result.skipped > 0;
    verified = live;
    lastCheck = now();
    if (!failed) lastSuccess = lastCheck;
    return result;
  }

  function runOnce() {
    if (!running) running = cycle().catch(error => {
      failed = true;
      verified.clear();
      throw error;
    }).finally(() => {
      running = undefined;
      if (!signal.aborted) notify?.();
    });
    return running;
  }

  async function tick() {
    try {
      await runOnce();
      failures = 0;
    } catch (error) {
      failures = Math.min(failures + 1, 4);
      if (!signal.aborted) console.warn("Live discovery deferred", error.name);
    }
    if (!signal.aborted) {
      timer = setTimeout(tick, Math.min(2147483647, Math.max(until - now(), delay * 2 ** failures)));
    }
  }

  return {
    status,
    runOnce,
    start(onCycle) {
      if (!started && !signal.aborted) {
        notify = onCycle;
        started = true;
        void tick();
      }
    },
    async stop() {
      clearTimeout(timer);
      abort.abort();
      await running?.catch(() => {});
    }
  };
}

let worker;
export function getLiveWorker() {
  return worker ??= createLiveWorker({
    interval: Number(process.env.LIVE_POLL_INTERVAL_MS || 60000),
    budget: Number(process.env.LIVE_POLL_HOURLY_BUDGET || 120)
  });
}
