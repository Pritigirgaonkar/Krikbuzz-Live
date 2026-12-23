import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import Match from "../models/Match.js";
import Ball from "../models/Ball.js";
import Prediction from "../models/Prediction.js";
import { createPrediction } from "../controllers/predictionController.js";
import { rankUsers, stats, getPredictionHistory } from "../controllers/leaderboardController.js";
import { planSettlements } from "../services/predictionScoringService.js";
import { storeDeliveries } from "../services/deliveryStorage.js";
import { initializeSocket } from "../services/websocketService.js";

mongoose.set("bufferCommands", false);
const id = () => new mongoose.Types.ObjectId();
const match = { _id: id(), matchType: "T20", status: "live", currentInnings: 1, innings: [] };
const pick = { _id: id(), user: id(), match: match._id, innings: 1, over: 0,
  bucket: "0-5", settlementStatus: "pending", points: 0, isScored: false };
const deliveries = (n, runs = 0) => Array.from({ length: n }, (_, i) => ({
  match: match._id, seq: i + 1, providerBallId: i + 1, innings: 1,
  over: 0, isLegal: true, runs: i < runs ? 1 : 0
}));

test("bucket boundaries, illegal extras, repeat scoring and historical protection", () => {
  for (const [runs, expected] of [[5, 10], [6, 3], [10, 3], [11, 0]]) {
    const balls = deliveries(6, 5);
    for (let i = 5; i < runs; i++) balls.unshift({ ...balls[0], isLegal: false, extras: 1 });
    const [change] = planSettlements(match, balls, [pick, { ...pick, settlementStatus: undefined }]);
    assert.equal(change.result.actualRuns, runs);
    assert.equal(change.result.points, expected);
    assert.deepEqual(planSettlements(match, balls, [{ ...pick, ...change.result }]), []);
    assert.deepEqual(planSettlements(match, balls, [{ ...pick, settlementStatus: undefined }]), []);
  }
  assert.throws(() => planSettlements(match, deliveries(7), [pick]), /Invalid over/);
});

test("short over waits for confirmation, unused overs cancel, corrections reopen", () => {
  const balls = deliveries(3);
  assert.deepEqual(planSettlements(match, balls, [pick]), []);
  for (const end of [{ currentInnings: 2 }, { status: "completed" }]) {
    const [short, unused] = planSettlements({ ...match, ...end }, balls, [pick, { ...pick, over: 1 }]);
    assert.equal(short.result.points, 10);
    assert.equal(unused.result.settlementStatus, "cancelled");
    const [reopen] = planSettlements(match, balls, [{ ...pick, ...short.result }]);
    assert.equal(reopen.pointsDelta, -10);
    assert.equal(reopen.result.settlementStatus, "pending");
  }
  const wickets = deliveries(10).map((b, i) => ({ ...b, over: Math.floor(i / 6), isWicket: true }));
  assert.equal(planSettlements(match, wickets, [{ ...pick, over: 1 }])[0].result.points, 10);
});

function response() {
  return { status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
}

test("submission eligibility, duplicate index errors and a competing delivery", async t => {
  const session = {};
  let current = match, started = false, competing = false, saved;
  t.mock.method(mongoose.connection, "transaction", cb => cb(session));
  t.mock.method(Match, "findOne", () => ({ session: () => current }));
  t.mock.method(Match, "updateOne", async (filter, update, options) => {
    assert.equal(options.session, session);
    assert.equal(filter._id, match._id);
    assert.equal(update.$inc.__v, 1);
    if (competing) throw Object.assign(new Error(), { code: 112 });
    return { matchedCount: 1 };
  });
  t.mock.method(Ball, "exists", filter => ({ session() {
    assert.equal(filter.isLegal, undefined);
    assert.equal(filter.over.$gte, 0);
    return started;
  } }));
  t.mock.method(Prediction, "create", async ([row], options) => {
    assert.equal(options.session, session);
    if (saved) throw Object.assign(new Error(), { code: 11000 });
    saved = row;
    return [row];
  });
  async function submit(body = {}, role = "fan") {
    const res = response();
    await createPrediction({ user: role && { _id: pick.user, role }, params: { id: String(match._id) },
      body: { innings: 1, over: 0, bucket: "0-5", ...body } }, res);
    return res.code;
  }
  assert.equal(await submit({}, null), 401);
  assert.equal(await submit({}, "admin"), 403);
  for (const invalid of [{ innings: 3 }, { over: 20 }, { bucket: "bad" }, { over: -1 }]) {
    assert.equal(await submit(invalid), 400);
  }
  current = { ...match, status: "completed" };
  assert.equal(await submit(), 400);
  current = match;
  competing = true;
  assert.equal(await submit(), 409);
  competing = false;
  started = true;
  assert.equal(await submit(), 400);
  started = false;
  assert.deepEqual(await Promise.all([submit(), submit()]), [201, 409]);
  assert.equal(saved.settlementStatus, "pending");
});

test("ties, accuracy, pending counts and private paginated history", async t => {
  const row = stats({ points: 13, totalPredictions: 5, settledPredictions: 3,
    correctPredictions: 1, cancelledPredictions: 1 });
  assert.equal(row.accuracy, 33.33);
  assert.equal(row.pendingPredictions, 1);
  const ranked = rankUsers([{ userId: "z", ...stats() }, ...["b", "a"].map(userId => ({ userId, ...row }))]);
  assert.deepEqual(ranked.map(r => [r.userId, r.rank]), [["a", 1], ["b", 1], ["z", 3]]);
  t.mock.method(Prediction, "find", filter => {
    assert.deepEqual(filter, { user: pick.user });
    return { select() { return this; }, sort() { return this; },
      skip(n) { assert.equal(n, 5); return this; }, limit() { return this; }, lean: () => [pick] };
  });
  const res = response();
  await getPredictionHistory({ user: { _id: pick.user }, params: {}, query: { page: "2", limit: "5" } }, res);
  assert.equal(res.body.predictions[0], pick);
});

test("storage rollback, post-commit private events, repeat sync and correction", { timeout: 10000 }, async t => {
  const require = createRequire(import.meta.url);
  const { io: connect } = require(resolve(dirname(require.resolve("socket.io")), "../client-dist/socket.io.js"));
  const old = process.env.JWT_SECRET;
  process.env.JWT_SECRET = randomUUID();
  const server = createServer();
  const io = initializeSocket(server);
  const clients = [];
  t.after(async () => {
    clients.forEach(c => c.disconnect());
    await io.close();
    if (old === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = old;
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const token = jwt.sign({ id: String(pick.user) }, process.env.JWT_SECRET, { expiresIn: "2m" });
  const events = [], guest = [];
  for (const [auth, log] of [[{ token }, events], [{}, guest]]) {
    const client = connect("http://127.0.0.1:" + server.address().port, {
      forceNew: true, auth, transports: ["websocket"], reconnection: false
    });
    clients.push(client);
    await once(client, "connect");
    client.emit("joinMatch", String(match._id));
    await once(client, "joinedMatch");
    client.onAny((name, data) => log.push({ name, data }));
  }

  let docs = [], prediction = pick, staged, fail = true, commits = 0;
  const session = {
    startTransaction() { staged = { docs: docs.slice(), prediction }; },
    inTransaction: () => !!staged,
    commitTransaction() {
      if (fail) throw new Error("rollback");
      ({ docs, prediction } = staged);
      staged = null;
      commits++;
    },
    abortTransaction() { staged = null; },
    endSession() {}
  };
  t.mock.method(Ball, "startSession", async () => session);
  const query = read => ({ select() { return this; }, sort() { return this; },
    session(s) { assert.equal(s, session); return this; }, lean: read });
  t.mock.method(Ball, "find", () => query(() => staged.docs));
  t.mock.method(Ball, "bulkWrite", (ops, options) => {
    assert.equal(options.session, session);
    let insertedCount = 0;
    for (const op of ops) {
      if (op.insertOne) {
        staged.docs.push(op.insertOne.document.toObject());
        insertedCount++;
      } else {
        const i = op.updateOne.filter.seq - 1;
        staged.docs[i] = { ...staged.docs[i], ...op.updateOne.update.$set };
      }
    }
    return { insertedCount, matchedCount: ops.length - insertedCount };
  });
  t.mock.method(Match, "findOneAndUpdate", (filter, update, options) => {
    assert.equal(options.session, session);
    assert.equal(filter._id, match._id);
    assert.equal(update.$inc.__v, 1);
    return match;
  });
  t.mock.method(Prediction, "find", filter => {
    assert.deepEqual(filter.settlementStatus.$in, ["pending", "settled", "cancelled"]);
    return query(() => [prediction]);
  });
  t.mock.method(Prediction, "bulkWrite", ([op], options) => {
    assert.equal(options.session, session);
    assert.equal(op.updateOne.filter.settlementStatus, prediction.settlementStatus);
    staged.prediction = { ...prediction, ...op.updateOne.update.$set };
    return { matchedCount: 1 };
  });
  const rows = deliveries(6, 5);
  const sync = () => storeDeliveries(match._id, rows, docs);
  await assert.rejects(sync(), /rollback/);
  assert.equal(staged, null);
  assert.equal(commits, 0);
  assert.deepEqual(events, []);
  fail = false;
  const receive = async () => {
    const done = clients.map(c => once(c, "globalLeaderboardUpdate"));
    await sync();
    await Promise.all(done);
  };
  await receive();
  assert.equal(prediction.points, 10);
  assert.equal((await sync()).skipped, 6);
  rows[5].runs = 1;
  await receive();
  assert.equal(prediction.points, 3);
  const payloads = name => events.filter(e => e.name === name).map(e => e.data);
  assert.deepEqual(payloads("userPointsUpdated").map(e => e.pointsDelta), [10, -7]);
  assert.equal(payloads("predictionSettled").length, 2);
  assert.equal(payloads("leaderboardUpdate").length, 2);
  assert.equal(payloads("ballCorrection").length, 1);
  assert.equal(guest.filter(e => e.name === "globalLeaderboardUpdate").length, 2);
  assert(!guest.some(e => ["predictionSettled", "userPointsUpdated"].includes(e.name)));
  assert.equal(mongoose.connection.readyState, 0);
});
