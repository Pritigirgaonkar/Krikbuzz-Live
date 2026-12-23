// Run with Newman available via NODE_PATH. Never import a local .env or open MongoDB.
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import mongoose from "mongoose";
import { app } from "../server.js";
import { initializeSocket } from "../services/websocketService.js";
import { stopSimulations } from "../services/simulationService.js";
import { gemini } from "../services/aiService.js";
import Match from "../models/Match.js";
import Ball from "../models/Ball.js";
import Prediction from "../models/Prediction.js";
import User from "../models/User.js";
import Chat from "../models/Chat.js";

const newman = createRequire(import.meta.url)("newman");
if (mongoose.connection.readyState) throw Error("Requires isolated storage");
mongoose.set("bufferCommands", false);
process.env.JWT_SECRET = randomUUID();
process.env.NODE_ENV = "test";
const password = randomUUID();
const users = [];
const match = new Match({ title: "Stars vs Kings", provider: "simulation", isDemo: true,
  teamA: { name: "Stars", shortName: "STA" }, teamB: { name: "Kings", shortName: "KIN" },
  status: "live", innings: [{ inningsNumber: 1, battingTeam: "Stars",
    score: { runs: 4, legalBalls: 1, wickets: 0 } }] });
const balls = [new Ball({ match: match._id, seq: 1, innings: 1, over: 0, ballInOver: "1",
  batter: "Blue", bowler: "Red", runs: 4, batterRuns: 4, wicketType: null, commentary: "Four!" })];
const picks = [];
function query(value) {
  return { sort() { return this; }, select() { return this; }, session() { return this; },
    async lean() { return value; }, then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } };
}
// Exercise real password hashing, login, JWT verification and role checks.
User.collection.insertOne = async doc => {
  users.push(User.hydrate(doc));
  return { acknowledged: true, insertedId: doc._id };
};
User.findOne = ({ email }) => query(users.find(u => u.email === email));
User.findById = id => query(users.find(u => String(u._id) === id));
User.find = () => query(users);
await User.create({ name: "Admin", email: "admin@example.invalid", password, role: "admin" });
Match.find = () => query([match]);
Match.findOne = Match.findById = () => query(match);
Match.findOneAndUpdate = async () => match;
Match.updateOne = async () => ({ matchedCount: 1 });
Match.prototype.save = async function () { await this.validate(); return this; };
Match.db.transaction = async callback => callback({ inTransaction: () => true });
Ball.find = f => query(balls.filter(b => b.seq > (f.seq?.$gt ?? 0)));
Ball.findOne = () => query(balls.at(-1));
Ball.exists = f => query(balls.some(b => b.over >= f.over.$gte));
Ball.prototype.save = async function () { await this.validate(); balls.push(this); return this; };
Prediction.create = async ([p]) => {
  if (picks.length) throw Object.assign(Error("Duplicate"), { code: 11000 });
  picks.push(new Prediction(p));
  return picks;
};
Prediction.find = () => query(picks);
Prediction.aggregate = async () => [{ _id: users[1]._id, points: 0, totalPredictions: 1 }];
Chat.countDocuments = async () => 0;
Chat.create = async payload => new Chat({ ...payload, createdAt: new Date() });
gemini.choose = async (_, input, choices) => choices[0];

const server = createServer(app);
const io = initializeSocket(server);
server.listen(0, "127.0.0.1");
await once(server, "listening");
const base = "http://127.0.0.1:" + server.address().port + "/api/";
const item = [];
const path = "matches/demo/";
const user = { id: "string", name: "string" };
const auth = { token: "string", user: { ...user, email: "string", role: "string" } };
const team = { name: "string", shortName: "string" };
const error = { message: "string" };
function check(name, route, status, shape, body, role, after = "") {
  const script = `
    const payload = pm.response.json();
    function verify(obj, schema) {
      if (typeof schema === 'string') {
        if (schema === 'integer') pm.expect(Number.isInteger(obj)).to.equal(true);
        else pm.expect(obj).to.be.a(schema);
      } else if (Array.isArray(schema)) {
        pm.expect(obj).to.be.an('array').and.not.empty;
        obj.forEach(v => verify(v, schema[0]));
      } else {
        for (const key of Object.keys(schema)) {
          pm.expect(obj).to.have.property(key);
          verify(obj[key], schema[key]);
        }
      }
    }
    pm.test('status', () => pm.response.to.have.status(${status}));
    pm.test('response fields and types', () => {
      verify(payload, ${JSON.stringify(shape)});
      ${after}
    });`;
  item.push({ name, request: { url: base + route, method: body ? "POST" : "GET",
    header: [{ key: "Content-Type", value: "application/json" },
      ...(role ? [{ key: "Authorization", value: "Bearer {{" + role + "}}" }] : [])],
    ...(body && { body: { mode: "raw", raw: JSON.stringify(body) } }) },
    event: [{ listen: "test", script: { type: "text/javascript", exec: script.split("\n") } }] });
}
const credentials = { email: "fan@example.invalid", password };
check("Health", "health", 200, { status: "string", message: "string" }, null, null,
  "pm.expect(payload.status).to.equal('ok')");
check("Signup ignores role escalation", "auth/signup", 201, auth,
  { ...credentials, name: "Fan", role: "admin" }, null,
  "pm.expect(payload.user.role).to.equal('fan'); pm.expect(payload.user).not.to.have.property('password')");
check("Invalid login", "auth/login", 401, error, { ...credentials, password: randomUUID() });
for (const role of ["fan", "admin"]) check(role + " login", "auth/login", 200, auth,
  { email: role + "@example.invalid", password }, null,
  "pm.expect(payload.user.role).to.equal('" + role + "'); pm.collectionVariables.set('" + role + "', payload.token)");
check("Match list", "matches", 200, { matches: [{ id: "string", title: "string", teamA: team, teamB: team,
  status: "string", currentInnings: "integer", isDemo: "boolean", innings: [{ inningsNumber: "integer",
    battingTeam: "string", score: { runs: "integer", wickets: "integer", legalBalls: "integer" } }] }] },
  null, null, "pm.expect(payload.matches[0].id).to.equal('demo')");
check("Ball feed", path + "balls?since=0", 200, { balls: [{ id: "string", seq: "integer",
  innings: "integer", over: "integer", ballInOver: "integer", batter: "string", bowler: "string",
  runs: "integer", batterRuns: "integer", extras: "integer", extraType: "string", isLegal: "boolean",
  isWicket: "boolean", commentary: "string" }] }, null, null,
  "pm.expect(payload.balls[0].wicketType).to.equal(null); pm.expect(payload.balls[0].seq).to.equal(1)");
check("Invalid cursor", path + "balls?since=-1", 400, error);
const pick = { innings: 1, over: 1, bucket: "0-5" };
const question = { question: "Current score?" };
for (const [route, body] of Object.entries({ predictions: pick, leaderboard: null, chat: { text: "Four" },
  ask: question, simulate: {} })) check("Anonymous " + route, path + route, 401, error, body);
check("Started over", path + "predictions", 409, error, { ...pick, over: 0 }, "fan");
check("Submit prediction", path + "predictions", 201, { message: "string", prediction: {
  id: "string", innings: "integer", over: "integer", bucket: "string", points: "integer",
  isScored: "boolean" } }, pick, "fan");
check("Duplicate", path + "predictions", 409, error, pick, "fan");
check("Leaderboard", path + "leaderboard", 200, { leaderboard: [{ rank: "integer", user,
  totalPoints: "integer", correctPredictions: "integer", totalPredictions: "integer" }] }, null, "fan");
check("Chat", path + "chat", 201, { message: "string", chat: { id: "string", user,
  text: "string", moderationStatus: "string", createdAt: "string" } }, { text: "Four!" }, "fan",
  "pm.expect(payload.chat.moderationStatus).to.equal('approved'); pm.expect(Date.parse(payload.chat.createdAt)).to.be.a('number').and.not.NaN");
check("Blocked chat", path + "chat", 422, error, { text: "kill you" }, "fan");
check("Ask", path + "ask", 200, { answer: "string" }, question, "fan",
  "pm.expect(payload.answer).to.include('4/0')");
check("Named team score", path + "ask", 200, { answer: "string" },
  { question: "How many runs has Stars scored?" }, "fan", "pm.expect(payload.answer).to.include('4/0')");
check("Unknown team", path + "ask", 200, { answer: "string" },
  { question: "How many runs has Fiction scored?" }, "fan", "pm.expect(payload.answer).to.include('not available')");
check("Fan cannot simulate", path + "simulate", 403, error, {}, "fan");
check("Admin simulation", path + "simulate", 200, { message: "string", matchId: "string",
  status: "string" }, {}, "admin", "pm.expect(payload.matchId).to.equal('demo'); pm.expect(payload.status).to.equal('live')");
check("Already running", path + "simulate", 409, error, {}, "admin");
try {
  const summary = await new Promise((resolve, reject) => newman.run({
    collection: { info: { name: "Krikbuzz isolated REST", schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" }, item },
    reporters: [], timeout: 45000, ignoreRedirects: true
  }, (err, s) => err ? reject(Error("Newman failed")) : resolve(s)));
  const { stats, failures, executions } = summary.run;
  for (const e of executions) console.log(e.item.name, e.response?.code);
  console.log("Requests", stats.requests.total, "assertions", stats.assertions.total, "failures", failures.length);
  for (const f of failures) console.log(f.source?.name, f.error?.name, f.error?.name === 'SyntaxError' ? f.error.message.slice(0,80) : '');
  if (failures.length || stats.requests.total !== item.length || stats.assertions.total !== item.length * 2)
    process.exitCode = 1;
} finally {
  await stopSimulations();
  io.nativeFeed.close();
  await new Promise(done => io.close(done));
}
