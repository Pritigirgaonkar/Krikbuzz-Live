import { attachNative } from "../sockets/native.js";
import { findMatch } from "./demo.js";
import { queueCommentary } from "./commentaryService.js";
import Match from "../models/Match.js";
import { replayBalls } from "./ballReplay.js";

import { Server } from "socket.io";
import jwt from "jsonwebtoken";

let io;

export const initializeSocket = (httpServer) => {
  io = new Server(httpServer, {
    destroyUpgrade: false,
    allowRequest(req, done) {
      const origin = process.env.CLIENT_URL;
      done(null, !req.headers.origin || !origin || origin === "*" || req.headers.origin === origin);
    },
    cors: {
      origin: process.env.CLIENT_URL || "*",
      methods: ["GET", "POST"]
    }
  });

  io.nativeFeed = attachNative(httpServer);

  // Optional JWT verification.
  // Public users can connect for live match updates.
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;

    if (!token) {
      socket.user = null;
      return next();
    }

    if (!process.env.JWT_SECRET) {
      return next(new Error("JWT_SECRET is not configured"));
    }

    try {
      socket.user = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
      next();
    } catch (error) {
      next(new Error("Invalid authentication token"));
    }
  });

  io.on("connection", (socket) => {


    if (socket.user?.id) socket.join("user:" + socket.user.id);
    const subscriptions = new Map();
    socket.data.matches = subscriptions;

    // Legacy string joins are live-only. Cursor joins buffer commits while reading history.
    socket.on("joinMatch", async input => {
      const legacy = typeof input === "string";
      let id = legacy ? input : input?.matchId;
      if (id === "demo") {
        const request = socket.data.demoRequest = {};
        const demo = await findMatch(id).select("_id").lean().catch(() => null);
        if (!socket.connected || request !== socket.data.demoRequest) return;
        if (!demo) return socket.emit("socketError", { message: "Demo unavailable" });
        id = socket.data.demoId = String(demo._id);
      }
      const since = legacy ? 0 : input?.since ?? 0;
      if (typeof id !== "string" || !/^[a-f\d]{24}$/i.test(id) ||
          !Number.isSafeInteger(since) || since < 0) {
        socket.emit("socketError", { message: "Invalid match ID or sequence cursor" });
        return;
      }
      const matchId = id.toLowerCase();
      const room = "match:" + matchId;
      const state = { cursor: since, pending: legacy ? null : [] };
      subscriptions.set(matchId, state);
      socket.join(room);
      try {
        if (!legacy) {
          const history = await replayBalls(matchId, since);
          const match = await Match.findById(matchId).select("innings currentInnings status").lean();
          if (subscriptions.get(matchId) !== state || !socket.connected) return;
          if (!match) throw new Error("Missing match");
          const pending = state.pending;
          state.pending = null;
          deliver(socket, state, "ballUpdate", { matchId, balls: history, replay: true });
          for (const [event, payload] of pending) deliver(socket, state, event, payload);
          if (!pending.some(([event]) => event === "scoreUpdate")) {
            socket.emit("scoreUpdate", { matchId, status: match.status,
              currentInnings: match.currentInnings, innings: match.innings });
          }
        }
        socket.emit("joinedMatch", {
          matchId, lastSeq: state.cursor, message: "Successfully joined match room"
        });
      } catch {
        if (subscriptions.get(matchId) !== state) return;
        subscriptions.delete(matchId);
        socket.leave(room);
        socket.emit("socketError", { matchId, message: "Replay failed. Rejoin with the last received sequence." });
      }
    });

    socket.on("leaveMatch", id => {
      if (id === "demo") {
        socket.data.demoRequest = null;
        id = socket.data.demoId;
      }
      if (typeof id !== "string") return;
      const matchId = id.toLowerCase();
      subscriptions.delete(matchId);
      socket.leave("match:" + matchId);
      socket.emit("leftMatch", { matchId, message: "Successfully left match room" });
    });
  });

  console.log("Socket.IO initialized");

  return io;
};

// Access Socket.IO instance from other services
export const getIO = () => {
  if (!io) {
    throw new Error("Socket.IO has not been initialized");
  }

  return io;
};

// Send an event to users watching a particular match
export const emitToMatch = (matchId, eventName, data) => {
  getIO().to(`match:${matchId}`).emit(eventName, data);
  if (eventName === "ballUpdate") scheduleLines(matchId, data.balls ?? [data]);
}

function scheduleLines(matchId, balls, isDemo) {
  const id = String(matchId);
  const namespace = io.of("/");
  for (const ball of balls) {
    queueCommentary(id, ball, payload => {
      for (const sid of namespace.adapter.rooms.get("match:" + id) ?? []) {
        const socket = namespace.sockets.get(sid);
        const state = socket?.data.matches?.get(id);
        if (state) deliver(socket, state, "ballCommentary", payload);
      }
    }, isDemo);
  }
};

function deliver(socket, state, event, payload) {
  if (state.pending) {
    state.pending.push([event, payload]);
    return;
  }
  if (event === "ballUpdate") {
    const balls = payload.balls.filter(b => b.seq > state.cursor);
    if (!balls.length) return;
    state.cursor = balls.at(-1).seq;
    socket.emit(event, { ...payload, balls });
  } else {
    socket.emit(event, payload);
  }
}

// Per-socket cursors suppress overlap between a committed batch and a replay query.
export function publishCommit(matchId, { inserted, corrected, score, transition, finished, settlements, isDemo }) {
  if (!io) return;
  const id = String(matchId);
  io.nativeFeed.publish(id, inserted, corrected);
  const namespace = io.of("/");
  for (const sid of namespace.adapter.rooms.get("match:" + id) ?? []) {
    const socket = namespace.sockets.get(sid);
    const state = socket?.data.matches?.get(id);
    if (!state) continue;
    const send = (event, data) => deliver(socket, state, event, { matchId: id, ...data });
    if (inserted.length) send("ballUpdate", { balls: inserted, replay: false });
    if (corrected.length) send("ballCorrection", { balls: corrected });
    if (score) send("scoreUpdate", score);
    if (transition) send("inningsUpdate", score);
    if (finished) send("matchCompleted", score);
  }
  publishSettlements(matchId, settlements);
  scheduleLines(id, inserted, isDemo);
  scheduleLines(id, corrected, isDemo);
}

// Call only after the surrounding transaction commits. Never send private picks to a match room.
export function publishSettlements(matchId, changes = []) {
  if (!io || !changes.length) return;
  const id = String(matchId);
  const deltas = new Map();
  let boardChanged = false;
  const namespace = io.of("/");
  const privateEvent = (owner, event, payload) => {
    for (const sid of namespace.adapter.rooms.get("user:" + owner) ?? []) {
      const socket = namespace.sockets.get(sid);
      if (socket?.user?.id === owner && socket.user.exp * 1000 > Date.now()) {
        socket.emit(event, { matchId: id, ...payload });
      }
    }
  };
  for (const change of changes) {
    const { userId, predictionId, innings, over, result, previousStatus, pointsDelta } = change;
    const owner = String(userId);
    privateEvent(owner, "predictionSettled", {
      predictionId, innings, over, previousStatus, ...result
    });
    deltas.set(owner, (deltas.get(owner) ?? 0) + pointsDelta);
    if (pointsDelta || previousStatus !== result.settlementStatus) boardChanged = true;
  }
  for (const [owner, pointsDelta] of deltas) {
    if (pointsDelta) privateEvent(owner, "userPointsUpdated", { pointsDelta });
  }
  if (boardChanged) {
    io.to("match:" + id).emit("leaderboardUpdate", { matchId: id });
    io.emit("globalLeaderboardUpdate", { matchId: id });
  }
}
