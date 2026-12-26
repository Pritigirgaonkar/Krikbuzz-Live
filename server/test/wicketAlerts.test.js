import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import webpush from "web-push";
import { app } from "../server.js";
import User from "../models/User.js";
import Ball from "../models/Ball.js";
import Match from "../models/Match.js";
import WicketAlert from "../models/WicketAlert.js";
import { publishCommit } from "../services/websocketService.js";
import { sendWickets, validEndpoint } from "../services/wicketAlerts.js";

const id = "a".repeat(24), other = "b".repeat(24);
const endpoint = "https://fcm.googleapis.com/fcm/send/test";
const wicket = { seq: 12, innings: 1, batter: "Sam", isWicket: true, wicketType: "bowled" };
const fixture = { _id: id, isDemo: true, title: "Stars vs Kings", status: "live",
  innings: [{ inningsNumber: 1, battingTeam: "Stars", score: { runs: 15, wickets: 1 } }] };
const query = value => ({ select() { return this; }, sort() { return this; }, lean: async () => value });
function config(t) {
  t.mock.property(process, "env", { ...process.env, JWT_SECRET: randomUUID(),
    VAPID_SUBJECT: "mailto:test@example.org", VAPID_PUBLIC_KEY: "mock", VAPID_PRIVATE_KEY: "mock" });
}

test("protected subscriptions isolate match, device and user, including unsubscribe", async t => {
  config(t);
  const rows = new Map();
  const key = ({ match, user, endpoint }) => [match, user, endpoint].join(":");
  t.mock.method(User, "findById", _id => ({ select: async () => ({ _id }) }));
  t.mock.method(Match, "findOne", filter => query({ ...fixture, _id: filter._id ?? id }));
  t.mock.method(WicketAlert, "updateOne", async scope => rows.set(key(scope), true));
  t.mock.method(WicketAlert, "exists", async scope => rows.has(key(scope)));
  t.mock.method(WicketAlert, "deleteOne", async scope => rows.delete(key(scope)));
  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const keys = { auth: Buffer.alloc(16).toString("base64url"), p256dh: Buffer.alloc(65, 4).toString("base64url") };
  const call = (method, match, user, body = { endpoint, keys }) => {
    const headers = { "Content-Type": "application/json" };
    if (user) headers.Authorization = "Bearer " + jwt.sign({ id: user }, process.env.JWT_SECRET);
    return fetch("http://127.0.0.1:" + server.address().port + "/api/matches/" + match +
      "/wicket-alerts" + (method === "POST" ? "/status" : ""), { method, headers, body: JSON.stringify(body) });
  };
  const enabled = async (match, user) => (await (await call("POST", match, user)).json()).enabled;
  for (const method of ["POST", "PUT", "DELETE"]) assert.equal((await call(method, id)).status, 401);
  assert.equal((await call("PUT", id, id, { endpoint, keys: {} })).status, 400);
  assert.equal((await call("PUT", id, id, { endpoint: "https://localhost/private", keys })).status, 400);
  assert.equal(validEndpoint("https://fcm.googleapis.com.example.org/fcm/send/test"), false);
  for (const match of ["demo", id, other]) assert.equal((await call("PUT", match, id)).status, 200);
  assert.equal(rows.size, 2);
  assert.equal(await enabled(id, other), false);
  await call("DELETE", id, other);
  assert.equal(await enabled(id, id), true);
  await call("DELETE", "demo", id);
  assert.equal(await enabled(id, id), false);
  assert.equal(await enabled(other, id), true);
});

test("only originating commits enqueue new wickets, with a durable claim per sequence", async t => {
  config(t);
  const claims = new Set();
  t.mock.method(Ball, "updateOne", async (filter, update) => {
    assert.deepEqual(filter.wicketPushClaimed, { $ne: true });
    assert.equal(update.$set.wicketPushClaimed, true);
    const key = filter.match + ":" + filter.seq;
    const claimed = claims.has(key);
    claims.add(key);
    return { modifiedCount: Number(!claimed) };
  });
  t.mock.method(Match, "findById", () => query(fixture));
  t.mock.method(WicketAlert, "find", scope => {
    assert.deepEqual(scope, { match: id });
    return query([{ endpoint, keys: {} }]);
  });
  const send = t.mock.method(webpush, "sendNotification", async () => {});
  publishCommit(id, { inserted: [{ seq: 11, isWicket: false }], corrected: [wicket] });
  for (let i = 0; i < 2; i++) publishCommit(id, { inserted: [wicket], corrected: [], isDemo: true });
  assert.equal(send.mock.callCount(), 0);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(send.mock.callCount(), 1);
  const [, raw, options] = send.mock.calls[0].arguments;
  const data = JSON.parse(raw);
  assert.match(data.title, /Demo wicket.*Stars vs Kings/);
  assert.match(data.body, /Sam.*bowled.*15\/1/);
  assert.equal(data.matchId, "demo");
  assert.equal(options.vapidDetails.publicKey, "mock");
  assert.ok(!raw.includes("mock"));
});

test("real wickets prune expired endpoints only and isolate delivery errors", async t => {
  t.mock.method(Ball, "updateOne", async () => ({ modifiedCount: 1 }));
  t.mock.method(Match, "findById", () => query({ ...fixture, isDemo: false }));
  t.mock.method(WicketAlert, "find", () => query([404, 410, 503, 200].map(code => ({ endpoint: endpoint + code }))));
  const removed = [];
  t.mock.method(WicketAlert, "deleteMany", async row => removed.push(row.endpoint));
  const send = t.mock.method(webpush, "sendNotification", async sub => {
    const statusCode = Number(sub.endpoint.slice(-3));
    if (statusCode !== 200) throw { statusCode };
  });
  await sendWickets(id, [wicket], null, {});
  assert.deepEqual(removed.sort(), [endpoint + 404, endpoint + 410]);
  assert.equal(send.mock.callCount(), 4);
  const payload = JSON.parse(send.mock.calls[3].arguments[1]);
  assert.equal(payload.matchId, id);
  assert.match(payload.title, /^Wicket/);
});
