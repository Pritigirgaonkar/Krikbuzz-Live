import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import Ball from "../models/Ball.js";
import Match from "../models/Match.js";
import Prediction from "../models/Prediction.js";
import { initializeSocket } from "../services/websocketService.js";
import { createLiveWorker } from "../services/liveSyncService.js";
import { getMatchStatus, mapFixture } from "../services/fixtureMapper.js";

test("fixture import requires explicit status and keeps team identity without invented scores", async () => {
  const fixture = {
    id: 12, localteam: { id: 10, name: "TBC", image_path: "https://cdn.sportmonks.com/images/team.png" },
    visitorteam: { id: 20, name: "TBC" }, status: "NS", starting_at: new Date(Date.now() + 86400000).toISOString()
  };
  const scheduled = await mapFixture(fixture);
  assert.equal(scheduled.status, "upcoming");
  assert.equal(scheduled.providerStatus, "NS");
  assert.equal(scheduled.teamA.providerTeamId, "10");
  assert.equal(scheduled.teamA.imagePath, fixture.localteam.image_path);
  for (const starting_at of [null, "invalid", "2018-01-01T06:00:00Z", "2018-10-14T12:30:00Z"]) {
    assert.equal(await mapFixture({ ...fixture, starting_at }), null);
  }
  for (const status of ["Unknown", "Incomplete", "Postponed", "Delayed"]) {
    assert.equal(await mapFixture({ ...fixture, status }), null);
  }
  assert.equal(getMatchStatus({ status: "Finished", live: true }), "completed");
  assert.equal(getMatchStatus({ status: "Innings Break", live: true }), "live");
  assert.equal(getMatchStatus({ status: "2nd Innings" }), "live");
  assert.equal(await mapFixture({ ...fixture, status: "Live", runs: [{ team_id: 10, wickets: 1 }] }), null);
  assert.equal(await mapFixture({ ...fixture, status: "Live", runs: [{ team_id: 99, score: 1, wickets: 0 }] }), null);
});

// The server package ships the browser client. Node 24 supplies WebSocket.
const require = createRequire(import.meta.url);
const { io: connect } = require(resolve(dirname(require.resolve("socket.io")), "../client-dist/socket.io.js"));
const active = async () => [];
const discover = async () => [{ id: 1 }];
const immediate = async () => {};

test("poll health separates fresh empty, partial, failed, stale and stopped feeds", async t => {
  let time = 0, list = [], down = false;
  const worker = createLiveWorker({ now: () => time, active, discover: async () => {
    if (down) throw new Error("offline");
    return list;
  }, sync: async id => id === "1" ? "live" : "pending" });
  t.after(() => worker.stop());
  assert.equal(worker.status().state, "disabled");
  worker.start();
  assert.equal(worker.status().state, "starting");
  await worker.runOnce();
  const empty = worker.status();
  assert.equal(empty.state, "ready");
  assert.deepEqual(empty.activeIds, []);
  list = [{ id: 1 }, { id: 2 }];
  time = 1000;
  await worker.runOnce();
  assert.deepEqual(worker.status(), { ...empty, state: "partial", activeIds: ["1"] });
  down = true;
  await assert.rejects(worker.runOnce());
  assert.equal(worker.status().state, "unavailable");
  time = 200000;
  assert.equal(worker.status().state, "stale");
  await worker.stop();
  assert.equal(worker.status().state, "disabled");
});

test("discovery, single flight, retries, budget, cooldown and stop", async () => {
  let calls = 0, clock = 0;
  const delays = [];
  const worker = createLiveWorker({ active, now: () => clock,
    sleep: async ms => delays.push(ms), discover: async () => {
      calls++;
      if (calls === 1) throw new TypeError("offline");
      if (calls === 2) throw new DOMException("timed out", "TimeoutError");
      return [];
    }
  });
  await Promise.all([worker.runOnce(), worker.runOnce()]);
  assert.equal(calls, 3);
  assert.deepEqual(delays, [500, 1000]);
  await worker.stop();
  await worker.runOnce();
  assert.equal(calls, 3);
  let hits = 0;
  const limited = createLiveWorker({ active, now: () => clock, budget: 2,
    discover: async () => {
      if (++hits === 1) throw Object.assign(new Error(), { status: 429, retryMs: 2000 });
      return [];
    }
  });
  await assert.rejects(limited.runOnce());
  await limited.runOnce();
  assert.equal(hits, 1);
  clock = 2000;
  await limited.runOnce();
  await limited.runOnce();
  assert.equal(hits, 2);
  clock = 3600001;
  await limited.runOnce();
  assert.equal(hits, 3);
  let tries = 0;
  const failed = createLiveWorker({ active, sleep: immediate, discover: async () => {
    tries++;
    throw Object.assign(new Error(), { status: 503 });
  } });
  await assert.rejects(failed.runOnce());
  assert.equal(tries, 3);
  const stopping = createLiveWorker({ active, discover: signal => new Promise((_, reject) =>
    signal.addEventListener("abort", () => reject(signal.reason))) });
  stopping.start();
  await stopping.stop();
});

// Only isolated in-memory fixtures. No database connection or real HTTP provider.
function snapshot(n, finished = false) {
  const balls = Array.from({ length: n }, (_, index) => ({
    id: 100 + index, fixture_id: 1, team_id: index < 3 ? 11 : 22,
    ball: (index % 3 + 1) / 10, scoreboard: index < 3 ? "S1" : "S2",
    batsman_id: 3, batsman: { fullname: "Test batter" }, bowler: { fullname: "Test bowler" },
    score: { name: "1 Run", runs: 1, ball: true, is_wicket: false,
      bye: 0, leg_bye: 0, noball: 0, noball_runs: 0 }
  }));
  const runs = [Math.min(n, 3), n - 3].filter(score => score > 0).map((score, i) =>
    ({ inning: i + 1, team_id: i ? 22 : 11, score, wickets: 0, overs: score / 10 }));
  const fixture = { id: 1, status: finished ? "Finished" : "Live", balls, runs,
    localteam_id: 11, visitorteam_id: 22, localteam: { name: "Test A" }, visitorteam: { name: "Test B" } };
  if (finished) {
    fixture.scoreboards = runs.flatMap(({ inning, team_id, score, overs }) => [
      { scoreboard: "S" + inning, team_id, type: "total", total: score, overs, wickets: 0 },
      { scoreboard: "S" + inning, team_id, type: "extra", wide: 0, noball_runs: 0,
        noball_balls: 0, bye: 0, leg_bye: 0, penalty: 0 }
    ]);
    fixture.batting = runs.map(r => ({ scoreboard: "S" + r.inning, player_id: 3, score: r.score }));
  }
  return fixture;
}

test("finished card reconciles a zero no-ball counter only with verified penalties", async () => {
  const { mapDeliveries } = await import("../services/deliveryMapper.js");
  const f = snapshot(1, true);
  const event = structuredClone(f.balls[0]);
  event.id++;
  Object.assign(event.score, { name: "1 No Ball + 1 Run", runs: 2, noball: 1, noball_runs: 1 });
  f.balls.unshift(event);
  f.batting[0].score = 2;
  f.runs[0].score = f.scoreboards[0].total = 3;
  f.scoreboards[1].noball_runs = 1;
  const match = await mapFixture(f);
  assert.equal(mapDeliveries(match, f).totals[0].legalBalls, 1);
  f.scoreboards[1].noball_runs = 0;
  assert.throws(() => mapDeliveries(match, f), /reconciliation/);
});

test("committed live updates, overlap replay, corrections and completion", { timeout: 20000 }, async t => {
  let match, docs = [], staged, commitTime, block, failCommit = false;
  let input = snapshot(1), requests = 0, listed = true;
  const mock = (object, key, fn) => t.mock.method(object, key, fn);
  const originalToken = process.env.SPORTMONKS_API_TOKEN;
  process.env.SPORTMONKS_API_TOKEN = "isolated";
  t.after(() => {
    if (originalToken === undefined) delete process.env.SPORTMONKS_API_TOKEN;
    else process.env.SPORTMONKS_API_TOKEN = originalToken;
  });
  mock(globalThis, "fetch", async url => {
    if (url.pathname.endsWith("/livescores")) return Response.json({ data: listed ? await discover() : [] });
    assert(url.pathname.endsWith("/fixtures/1"));
    requests++;
    return Response.json({ data: input });
  });
  mock(Match, "findOne", () => ({ lean: async () => match }));
  mock(Match, "findById", () => ({ select: () => ({ lean: async () => match }) }));
  mock(Match.prototype, "save", async function () { staged.match = this.toObject(); });
  mock(Match, "updateOne", async (_, update) => {
    staged.match = { ...match, ...update.$set };
    return { matchedCount: 1 };
  });
  mock(Match, "findOneAndUpdate", async (filter, update, options) => {
    assert(options.session.inTransaction());
    assert.equal(update.$inc.__v, 1);
    return staged.match;
  });
  mock(Prediction, "find", () => ({ session() { return this; }, lean: async () => [] }));
  mock(Ball, "find", query => ({
    session() { return this; }, sort() { return this; }, select() { return this; },
    async lean() {
      const snapshot = docs;
      if (query.seq && block) {
        block.started.resolve();
        await block.release.promise;
      }
      const records = query.seq && block?.stale ? snapshot : docs;
      return records.filter(d => d.seq > (query.seq?.$gt ?? 0));
    }
  }));
  mock(Ball, "startSession", async () => ({
    startTransaction() { staged = { match, docs: docs.map(d => ({ ...d })) }; },
    inTransaction: () => !!staged,
    async commitTransaction() {
      if (failCommit) throw new Error("rejected");
      ({ match, docs } = staged);
      staged = null;
      commitTime = performance.now();
    },
    async abortTransaction() { staged = null; },
    async endSession() {}
  }));
  mock(Ball, "bulkWrite", async operations => {
    let matchedCount = 0, insertedCount = 0;
    for (const op of operations) {
      if (op.insertOne) {
        staged.docs.push(op.insertOne.document.toObject());
        insertedCount++;
      } else {
        Object.assign(staged.docs[op.updateOne.filter.seq - 1], op.updateOne.update.$set);
        matchedCount++;
      }
    }
    return { matchedCount, insertedCount };
  });

  const worker = createLiveWorker({ active });
  const server = createServer();
  const io = initializeSocket(server);
  const clients = [];
  t.after(async () => {
    await worker.stop();
    for (const c of clients) c.disconnect();
    await new Promise(r => io.close(r));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  await worker.runOnce();
  assert.equal(docs.length, 1);
  const id = String(match._id);
  const other = "aaaaaaaaaaaaaaaaaaaaaaaa";
  const endpoint = "http://127.0.0.1:" + server.address().port;
  const join = async (c, payload) => {
    const joined = once(c, "joinedMatch");
    c.emit("joinMatch", payload);
    await joined;
  };
  async function client(room) {
    const c = connect(endpoint, { transports: ["websocket"], forceNew: true, reconnection: false });
    clients.push(c);
    c.events = [];
    c.onAny((event, payload) => c.events.push({ event, payload, time: performance.now() }));
    await new Promise((ok, fail) => c.once("connect", ok).once("connect_error", fail));
    await join(c, room);
    return c;
  }
  const group = await Promise.all(Array.from({ length: 50 }, () => client(id)));
  const outsider = await client(other);
  const leaver = await client(id);
  const left = once(leaver, "leftMatch");
  leaver.emit("leaveMatch", id);
  await left;
  const start = performance.now();
  const delivered = Promise.all(group.map(c => once(c, "ballUpdate")));
  input = snapshot(2);
  failCommit = true;
  await worker.runOnce();
  assert.equal(docs.length, 1);
  failCommit = false;
  await worker.runOnce();
  await delivered;
  const elapsed = group.map(c => c.events.find(e => e.event === "ballUpdate").time - commitTime)
    .sort((a,b) => a-b);
  console.log("50 clients ms median/p95/max", elapsed[24], elapsed[47], elapsed[49]);
  assert(elapsed[0] >= 0 && elapsed[49] < 1000 && commitTime >= start);
  await worker.runOnce();
  input.balls[0].commentary = "Corrected";
  const corrected = once(group[0], "ballCorrection");
  await worker.runOnce();
  assert.equal((await corrected)[0].balls[0].seq, 1);
  assert(group.every(c => c.events.filter(e => e.event === "ballUpdate").length === 1));

  const reconnect = group[0];
  reconnect.disconnect();
  input = snapshot(3);
  await worker.runOnce();
  reconnect.connect();
  await once(reconnect, "connect");
  block = { started: Promise.withResolvers(), release: Promise.withResolvers() };
  const transition = once(reconnect, "inningsUpdate");
  const ready = join(reconnect, { matchId: id, since: 2 });
  await block.started.promise;
  input = snapshot(4);
  await worker.runOnce();
  block.release.resolve();
  await ready;
  block = null;
  const sequence = c => c.events.filter(e => e.event === "ballUpdate").flatMap(e => e.payload.balls.map(b => b.seq));
  assert.deepEqual(sequence(reconnect), [2, 3, 4]);
  assert.equal((await transition)[0].currentInnings, 2);
  // Also exercise a read which finished before the concurrent transaction committed.
  block = { started: Promise.withResolvers(), release: Promise.withResolvers(), stale: true };
  const rejoin = join(reconnect, { matchId: id, since: 4 });
  await block.started.promise;
  input = snapshot(5);
  await worker.runOnce();
  block.release.resolve();
  await rejoin;
  block = null;
  assert.deepEqual(sequence(reconnect), [2, 3, 4, 5]);
  listed = false;
  input.status = "Finished";
  await worker.runOnce();
  assert.equal(match.status, "live");
  input = snapshot(6, true);
  const final = Promise.all(group.map(c => once(c, "matchCompleted")));
  await worker.runOnce();
  assert((await final).every(([event]) => event.status === "completed"));
  const count = requests;
  await worker.runOnce();
  assert.equal(requests, count);
  for (const client of group) assert.deepEqual(sequence(client), [2,3,4,5,6]);
  assert.deepEqual(sequence(outsider), []);
  assert.deepEqual(sequence(leaver), []);
  assert.equal(docs.length, 6);
});
