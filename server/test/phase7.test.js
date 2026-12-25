import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { WebSocket as ServerSocket } from "ws";
import { app } from "../server.js";
import Ball from "../models/Ball.js";
import Match from "../models/Match.js";
import Prediction from "../models/Prediction.js";
import User from "../models/User.js";
import Chat from "../models/Chat.js";
import { gemini } from "../services/aiService.js";
import { replayCommentary } from "../services/commentaryService.js";
import { summarizeReal } from "../services/inningsSummary.js";
import { initializeSocket, publishCommit } from "../services/websocketService.js";
import { generateDelivery, startDemo, startMatchSimulation, stopSimulations } from "../services/simulationService.js";
import { demoFilter } from "../services/demo.js";

const require = createRequire(import.meta.url);
const { io: connect } = require(resolve(dirname(require.resolve("socket.io")), "../client-dist/socket.io.js"));
const oid = () => new mongoose.Types.ObjectId();
const timeout = { timeout: 15000 };
const query = read => ({
  sort() { return this; }, select() { return this; }, limit(n) { this.n = n; return this; },
  session() { return this; }, async lean() { return read(this.n); },
  then(ok, fail) { return Promise.resolve().then(() => read(this.n)).then(ok, fail); }
});

async function fixture(t) {
  assert.equal(mongoose.connection.readyState, 0);
  const match = new Match({ title: "Demo", provider: "simulation", isDemo: true,
    teamA: { name: "Stars", shortName: "STA" }, teamB: { name: "Kings", shortName: "KIN" } });
  const real = { _id: oid(), provider: "sportmonks", isDemo: false };
  const id = String(match._id);
  const rows = [], picks = [], sockets = [];
  const control = {};
  const old = process.env.JWT_SECRET;
  process.env.JWT_SECRET = randomUUID();
  const user = { _id: oid(), role: "fan", name: "Fan" };
  const token = jwt.sign({ id: String(user._id) }, process.env.JWT_SECRET);
  t.mock.method(gemini, "choose", async (_, input, choices) => choices[0]);
  t.mock.method(User, "findById", () => query(() => user));
  t.mock.method(User, "find", () => query(() => []));
  t.mock.method(Chat, "countDocuments", async () => 0);
  t.mock.method(Chat, "create", async data => ({ ...data, _id: oid() }));
  t.mock.method(Match.db, "transaction", async fn => fn({ inTransaction: () => true }));
  const lookup = key => String(key) === id ? match : String(key) === String(real._id) ? real : null;
  t.mock.method(Match, "findById", key => query(() => lookup(key)));
  t.mock.method(Match, "findOne", filter => query(() => {
    if (filter._id) return lookup(filter._id);
    assert.deepEqual(filter, demoFilter);
    return match;
  }));
  t.mock.method(Match, "find", () => query(() => [match]));
  t.mock.method(Match, "updateOne", async () => ({ matchedCount: 1 }));
  t.mock.method(Match, "findOneAndUpdate", async filter => {
    assert.deepEqual(filter, { _id: filter._id, ...demoFilter });
    if (String(filter._id) !== id) return null;
    await control.lock?.();
    return match;
  });
  t.mock.method(Match.prototype, "save", async function () { await this.validate(); return this; });
  t.mock.method(Ball.prototype, "save", async function () {
    await this.validate();
    assert.equal(this.seq, rows.length + 1);
    rows.push(this.toObject());
    return this;
  });
  t.mock.method(Ball, "findOne", () => query(() => rows.at(-1)));
  const select = f => rows.filter(b => String(b.match) === String(f.match) &&
    (!f.innings || f.innings === b.innings) && b.seq >= (f.seq?.$gte ?? 0) &&
    b.seq > (f.seq?.$gt ?? 0) && b.over >= (f.over?.$gte ?? 0));
  t.mock.method(Ball, "exists", f => query(() => select(f).length));
  t.mock.method(Ball, "find", f => query(async n => {
    const result = select(f).slice(0, n);
    if (f.seq?.$gt != null) await control.read?.(f);
    return result;
  }));
  t.mock.method(Prediction, "find", f => query(() => picks.filter(p =>
    !f.over || (p.over >= f.over.$gte && p.over < f.over.$lt))));
  t.mock.method(Prediction, "create", async ([p]) => {
    const row = { ...p, _id: oid() };
    picks.push(row);
    return [row];
  });
  t.mock.method(Prediction, "bulkWrite", async ops => {
    for (const { updateOne: op } of ops)
      Object.assign(picks.find(p => p._id === op.filter._id), op.update.$set);
    return { matchedCount: ops.length };
  });
  t.mock.method(Prediction, "aggregate", async () => []);
  const server = createServer(app);
  const io = initializeSocket(server);
  t.after(async () => {
    for (const ws of sockets) ws.close();
    io.nativeFeed.close();
    await new Promise(done => io.close(done));
    if (old === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = old;
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const host = "127.0.0.1:" + server.address().port;
  const url = "http://" + host;
  const api = (path, body, auth = true) => fetch(url + "/api/" + path, {
    headers: { "Content-Type": "application/json", ...(auth && { Authorization: "Bearer " + token }) },
    method: body ? "POST" : "GET", body: JSON.stringify(body)
  });
  function native(key = "demo", since = 0) {
    const ws = new WebSocket("ws://" + host + "/ws?matchId=" + key + "&since=" + since);
    sockets.push(ws);
    ws.received = [];
    ws.onmessage = e => ws.received.push({ ...JSON.parse(e.data), time: performance.now() });
    return ws;
  }
  const step = (roll = .6) => generateDelivery(id, () => roll);
  return { match, real, id, rows, picks, user, control, api, url, native, step, io };
}

async function until(ok) {
  const end = Date.now() + 5000;
  while (!ok()) {
    assert.ok(Date.now() < end, "event deadline exceeded");
    await wait(5);
  }
}

test("G2 demo saves three local highlights per innings and clears them next cycle", timeout, async t => {
  const { match, step, io } = await fixture(t);
  const events = [];
  t.mock.method(io, "to", () => ({ emit: (event, data) => events.push([event, data]) }));
  await step(.01);
  for (let i = 0; i < 10; i++) await step(.1);
  await step(.6);
  const summaries = match.toJSON().summaries;
  assert.equal(summaries[1].highlights.length, 3);
  assert.equal(summaries[2].source, "local");
  assert.equal(events.filter(([event]) => event === "inningsSummary").length, 2);
  assert.equal(gemini.choose.mock.callCount(), 0);
  await step(.1);
  assert.equal(match.summaries, undefined);
});

test("G2 real innings claim survives duplicate events and restart, with offline fallback", async t => {
  const row = { inningsNumber: 1, battingTeam: "India", score: { runs: 191, wickets: 8, legalBalls: 120 } };
  const match = { _id: oid(), status: "live", innings: [row], currentInnings: 1 };
  const stored = {};
  t.mock.method(Match, "updateOne", async (filter, update) => {
    const [path, summary] = Object.entries(update.$set)[0];
    const condition = filter[path + ".fingerprint"];
    const key = summary.inningsNumber;
    if (condition.$ne && stored[key]?.fingerprint === condition.$ne) return { modifiedCount: 0 };
    stored[key] = summary;
    return { modifiedCount: 1 };
  });
  const choose = t.mock.method(gemini, "choose", async (_, input, choices) => choices[1]);
  await summarizeReal(match);
  assert.deepEqual(stored, {});
  match.providerStatus = "Innings Break";
  await Promise.all([summarizeReal(match), summarizeReal(match)]);
  await summarizeReal({ ...match, summaries: structuredClone(stored) });
  assert.equal(choose.mock.callCount(), 1);
  assert.equal(stored[1].source, "gemini");
  assert.equal(stored[1].highlights.length, 3);
  assert.match(stored[1].highlights[0], /191\/8/);
  choose.mock.mockImplementation(async () => { throw Error("offline"); });
  match.innings.push({ inningsNumber: 2, battingTeam: "Sri Lanka",
    score: { runs: 161, wickets: 7, legalBalls: 120 } });
  await summarizeReal({ ...match, currentInnings: 2, status: "completed", providerStatus: "Finished" });
  assert.equal(stored[2].source, "local");
  assert.equal(stored[2].highlights.length, 3);
  assert.match(stored[2].highlights[0], /161/);
});

test("demo commentary uses local wording without Gemini", timeout, async t => {
  const { step, id } = await fixture(t);
  const { inserted: [ball] } = await step(.1);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(gemini.choose.mock.callCount(), 0);
  assert.match(replayCommentary(id, ball), /wicket/);
});

test("T20 extras, overs, wickets, chase, two loops, restart cursor and cycle-scoped picks", timeout, async t => {
  const { match, rows, step, picks, api, id } = await fixture(t);
  const predict = () => api("matches/demo/predictions", { innings: 1, over: 0, bucket: "0-5" });
  assert.equal((await predict()).status, 201);
  await step(.01);
  await step(.06);
  assert.deepEqual(rows.map(b => [b.extraType, b.isLegal, b.runs]), [["wide", false, 1], ["no-ball", false, 1]]);
  for (let i = 0; i < 6; i++) await step(.1);
  assert.equal(picks[0].points, 10);
  const listed = (await (await api("matches")).json()).matches[0];
  assert.equal(listed.id, "demo");
  assert.equal(listed._id, id);
  const score = listed.innings[0].score;
  assert.deepEqual(score, { runs: 2, wickets: 6, legalBalls: 6, overs: "1.0", runRate: 2 });
  for (let i = 0; i < 4; i++) await step(.1);
  assert.equal(rows.at(-1).over, 1);
  assert.equal(match.currentInnings, 2);
  assert.equal((await step()).finished, true);
  assert.equal(match.status, "completed");
  await step(.1);
  assert.equal(match.demoCycle, 1);
  assert.equal(match.innings[0].score.runs, 0);
  assert.equal(rows.at(-1).seq, 14);
  assert.equal((await api("matches/demo/predictions", { innings: 1, over: 1, bucket: "0-5" })).status, 201);
  for (let i = 0; i < 9; i++) await step(.1);
  assert.equal(picks[1].points, 10);
  assert.equal(picks[0].actualRuns, 2);
  assert.equal((await step(.01)).finished, true);
  // Reload the persisted match and query the existing maximum after a restart.
  const restored = Match.hydrate(match.toObject());
  Match.findOneAndUpdate.mock.mockImplementation(async () => restored);
  await generateDelivery(id, () => .5);
  assert.equal(restored.demoCycle, 2);
  assert.deepEqual(rows.map(b => b.seq), Array.from({ length: 25 }, (_, i) => i + 1));
});

test("REST contracts, demo aliases, real match guard and native validation", timeout, async t => {
  const { api, step, real, native, rows } = await fixture(t);
  assert.equal((await (await api("health")).json()).status, "ok");
  await step();
  const path = "matches/demo/";
  const body = await (await api(path + "balls?since=0")).json();
  assert.deepEqual(Object.keys(body), ["balls"]);
  assert.equal(body.balls[0].ballInOver, 1);
  assert.equal(body.balls[0].seq, 1);
  assert.deepEqual(await (await api(path + "balls?since=1")).json(), { balls: [] });
  assert.equal((await api(path + "balls?since=-1")).status, 400);
  assert.equal((await api(path + "leaderboard")).status, 200);
  assert.equal((await api(path + "chat", { text: "Four!" })).status, 201);
  assert.match((await (await api(path + "ask", { question: "Score?" })).json()).answer, /3\/0/);
  assert.equal((await api(path + "simulate", {}, false)).status, 401);
  assert.equal((await api(path + "simulate", {})).status, 403);
  await assert.rejects(startMatchSimulation(real._id), /Demo match/);
  await assert.rejects(generateDelivery(real._id), /unavailable/);
  assert.equal(rows.length, 1);
  for (const [key, since] of [["bad", 0], ["demo", -1], ["demo", "1.5"], ["demo", "9007199254740992"]]) {
    const ws = native(key, since);
    await new Promise(resolve => ws.onerror = resolve);
    assert.equal(ws.received.length, 0);
  }
});

test("native reconnect buffers overlapping commits and shares Socket.IO's demo stream", timeout, async t => {
  const { step, native, control, id, url, real } = await fixture(t);
  await step();
  const first = native();
  await until(() => first.received.length === 1);
  first.close();
  await step();
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  control.read = async () => { entered.resolve(); await release.promise; };
  const client = native("demo", first.received[0].seq);
  await entered.promise;
  publishCommit(id, { inserted: [(await step()).inserted[0]], corrected: [] });
  await step();
  release.resolve();
  await until(() => client.received.length === 3);
  const legacy = connect(url, { transports: ["websocket"], reconnection: false });
  t.after(() => legacy.disconnect());
  const joined = once(legacy, "joinedMatch");
  legacy.emit("joinMatch", { matchId: "demo", since: 4 });
  assert.equal((await joined)[0].matchId, id);
  const next = once(legacy, "ballUpdate");
  publishCommit(real._id, { inserted: [{ seq: 99, runs: 1 }], corrected: [] });
  await step();
  assert.equal((await next)[0].balls[0].seq, 5);
  await until(() => client.received.length >= 4);
  assert.deepEqual(client.received.map(b => b.seq), [2, 3, 4, 5]);
  assert.ok(client.received.every(b => b.type === "ball" && b.matchId === "demo" && b.runs === 3));
});

test("120 legal balls end an innings and a multi-page replay preserves history", timeout, async t => {
  const { match, step, rows, native, id } = await fixture(t);
  // Historic rows predate this cycle and must remain in replay only.
  for (let seq = 1; seq <= 260; seq++) rows.push({
    match: id, seq, innings: 1, over: 0, runs: 6, isLegal: true, ballInOver: "1"
  });
  match.status = "completed";
  for (let i = 0; i < 119; i++) await step(.5);
  await step(.01);
  assert.equal(match.currentInnings, 1);
  assert.equal((await step(.5)).transition, true);
  assert.equal(match.innings[0].score.overs, "20.0");
  assert.equal(match.innings[0].score.runs, 241);
  const client = native();
  await until(() => client.received.length >= rows.length);
  assert.deepEqual(client.received.map(b => b.seq), rows.map(b => b.seq));
});

test("50 native clients receive every committed delivery within one second", timeout, async t => {
  const { step, native } = await fixture(t);
  await step();
  const clients = Array.from({ length: 50 }, () => native());
  await until(() => clients.every(c => c.received.length === 1));
  const times = [];
  for (let seq = 2; seq <= 7; seq++) {
    const start = performance.now();
    await step();
    await until(() => clients.every(c => c.received.length >= seq));
    for (const c of clients) {
      assert.equal(c.received.length, seq);
      assert.equal(c.received.at(-1).seq, seq);
      times.push(c.received.at(-1).time - start);
    }
  }
  times.sort((a, b) => a - b);
  const percentile = p => times[Math.ceil(times.length * p) - 1];
  console.log("Native 300 deliveries ms median/p95/max", (times[149] + times[150]) / 2, percentile(.95), times.at(-1));
  assert.ok(times.at(-1) < 1000);
});

test("heartbeat reaps silent peers and congested clients can resume by cursor", timeout, async t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { step, native } = await fixture(t);
  await step();
  const silent = native();
  await until(() => silent.received.length === 1);
  // Suppress the ping to simulate a peer that never returns its pong.
  const ping = t.mock.method(ServerSocket.prototype, "ping", () => {});
  t.mock.timers.tick(30000);
  assert.equal(ping.mock.callCount(), 1);
  t.mock.timers.tick(30000);
  await until(() => silent.readyState === WebSocket.CLOSED);
  ping.mock.restore();
  const slow = native();
  await until(() => slow.received.length === 1);
  const backlog = t.mock.getter(ServerSocket.prototype, "bufferedAmount", () => 2 ** 21);
  await step();
  await until(() => slow.readyState === WebSocket.CLOSED);
  backlog.mock.restore();
  const resumed = native("demo", 1);
  await until(() => resumed.received.length === 1);
  assert.equal(resumed.received[0].seq, 2);
});

test("production worker designation and lease expiry guard delivery ownership", timeout, async t => {
  const { match, id, rows, step } = await fixture(t);
  const previous = { NODE_ENV: process.env.NODE_ENV, DEMO_WORKER: process.env.DEMO_WORKER };
  t.after(() => {
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  process.env.NODE_ENV = "production";
  process.env.DEMO_WORKER = "false";
  assert.equal(await startMatchSimulation(id), false);
  assert.equal(await startDemo(), false);
  process.env.DEMO_WORKER = "true";
  match.demoOwner = "another-worker";
  match.demoLeaseUntil = new Date(Date.now() + 60000);
  assert.equal(await startMatchSimulation(id), false);
  await assert.rejects(step(), e => e.constructor.name === "LeaseBusy");
  assert.equal(rows.length, 0);
  match.demoLeaseUntil = new Date(0);
  await step();
  assert.equal(rows.length, 1);
  assert.notEqual(match.demoOwner, "another-worker");
});

test("admin starts one timer, scheduled loop and graceful shutdown drain in-flight work", timeout, async t => {
  const { api, rows, user, real, control, match, native, io } = await fixture(t);
  user.role = "admin";
  assert.equal((await api("matches/" + real._id + "/simulate", {})).status, 403);
  match.status = "completed";
  const start = performance.now();
  try {
    assert.equal((await api("matches/demo/simulate", {})).status, 200);
    assert.equal(await startDemo(), false);
    assert.equal((await api("matches/demo/simulate", {})).status, 409);
    assert.equal(rows.length, 1);
    match.status = "completed";
    await until(() => rows.length === 2);
    const elapsed = performance.now() - start;
    assert.ok(elapsed >= 2900 && elapsed < 4000);
    assert.equal(match.demoCycle, 2);
    const client = native();
    await until(() => client.received.length === 2);
    const entered = Promise.withResolvers(), release = Promise.withResolvers();
    control.lock = () => { entered.resolve(); return release.promise; };
    await entered.promise;
    const stopping = stopSimulations();
    release.resolve();
    await stopping;
    assert.equal(rows.length, 3);
    await until(() => client.received.length === 3);
    assert.equal(gemini.choose.mock.callCount(), 0);
    assert.equal(await startDemo(), false);
    io.nativeFeed.close();
    await until(() => client.readyState === WebSocket.CLOSED);
  } finally {
    await stopSimulations();
  }
});
