import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import WebSocket from "ws";
import { createHub } from "../services/redisHub.js";
import Match from "../models/Match.js";
import Ball from "../models/Ball.js";

const require = createRequire(import.meta.url);
const { io: connect } = require(resolve(dirname(require.resolve("socket.io")), "../client-dist/socket.io.js"));
const matchId = "123456789012345678901234";
const query = rows => ({
  select() { return this; }, limit() { return this; }, sort() { return this; },
  async lean() { return rows; }
});

function mockRedis() {
  const subs = new Set();
  return class extends EventEmitter {
    duplicate() { return new this.constructor(); }
    connect() {}
    disconnect() { subs.delete(this); }
    subscribe() { subs.add(this); }
    async publish(channel, raw) {
      for (const sub of subs) {
        sub.emit("message", channel, raw);
        sub.emit("message", channel, raw); // simulate duplicate transport delivery
      }
    }
  };
}

async function exercise(t, url, Client) {
  const channel = "test:" + randomUUID();
  const rows = [{ seq: 1, runs: 1 }];
  t.mock.method(Match, "findOne", () => query({ _id: matchId }));
  t.mock.method(Match, "findById", () => query({ status: "live" }));
  t.mock.method(Ball, "find", f => query(rows.filter(b => b.seq > f.seq.$gt)));
  async function instance(name) {
    const api = await import("../services/websocketService.js?" + name);
    const server = createServer();
    const io = api.initializeSocket(server);
    t.after(() => { io.hub?.close(); io.nativeFeed.close(); io.close(); });
    io.hub = await createHub(url, channel, api.receiveHub, () => assert.fail("Redis disconnected"), Client);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    return { api, hub: io.hub, host: "127.0.0.1:" + server.address().port };
  }
  const a = await instance("a"), b = await instance("b");
  if (!Client) {
    assert.equal(await a.hub.claimWorker(), true);
    assert.equal(await b.hub.claimWorker(), false);
    const attempts = await Promise.all([a,b,a,b,a,b].map(s => s.hub.reserveChat("fan")));
    assert.equal(attempts.reduce((x,y) => x+y), 5);
    await a.hub.releaseWorker();
  }
  const clients = await Promise.all([a,b].map(async ({ host }) => {
    const socket = connect("http://" + host, { transports: ["websocket"], reconnection: false });
    const ws = new WebSocket("ws://" + host + "/ws?matchId=" + matchId);
    t.after(() => { socket.disconnect(); ws.terminate(); });
    const native = [], balls = [], messages = [], privateEvents = [];
    ws.on("message", raw => native.push(JSON.parse(raw).seq));
    socket.on("ballUpdate", data => balls.push(...data.balls.map(b => b.seq)));
    socket.on("newChatMessage", data => messages.push(data.id));
    socket.on("predictionSettled", data => privateEvents.push(data));
    socket.emit("joinMatch", { matchId, since: 0 });
    await Promise.all([once(socket, "joinedMatch"), once(ws, "message")]);
    return { native, balls, messages, privateEvents };
  }));
  rows.push({ seq: 2, runs: 2 }, { seq: 3, runs: 2 });
  for (const [api, seq] of [[a.api, 3], [b.api, 2]]) {
    const ball = rows[seq - 1];
    api.publishCommit(matchId, { inserted: [ball], corrected: [], isDemo: true,
      settlements: [{ userId: "fan", pointsDelta: 1, result: { settlementStatus: "settled" } }] });
  }
  b.api.emitToMatch(matchId, "newChatMessage", { id: "chat", matchId, moderationStatus: "approved" });
  for (let i = 0; i < 100 && clients.some(c => c.native.length < 3 || c.balls.length < 3 || !c.messages.length); i++)
    await wait(20);
  for (const client of clients) assert.deepEqual(client, {
    native: [1,2,3], balls: [1,2,3], messages: ["chat"], privateEvents: []
  });
}

test("G1 two hubs replay and fan out once without private leaks", { timeout: 10000 },
  t => exercise(t, "", mockRedis()));
test("G1 real Redis fanout, worker exclusion and shared fan limit",
  { skip: !process.env.REDIS_TEST_URL, timeout: 15000 }, t => exercise(t, process.env.REDIS_TEST_URL));
