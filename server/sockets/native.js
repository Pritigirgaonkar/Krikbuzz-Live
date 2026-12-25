import { WebSocketServer, WebSocket } from "ws";
import { findMatch } from "../services/demo.js";
import { replayBalls } from "../services/ballReplay.js";

const page = 256;
const maxBuffered = 1024 * 1024;
export function attachNative(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const rooms = new Map();
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate();
      else { ws.alive = false; ws.ping(); }
    }
  }, 30000);
  heartbeat.unref();

  function send(ws, ball) {
    if (ball.seq <= ws.cursor || ws.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > maxBuffered) return ws.terminate();
    ws.send(JSON.stringify({ ...ball, matchId: ws.alias, type: "ball" }));
    ws.cursor = ball.seq;
  }

  async function subscribe(ws, id, since) {
    ws.alive = true;
    ws.on("pong", () => { ws.alive = true; });
    ws.on("error", () => ws.terminate());
    if (id === null) {
      ws.home = true;
      return;
    }
    const match = await findMatch(id).select("_id").lean();
    if (ws.readyState !== WebSocket.OPEN) return;
    if (!match) return ws.close(1008, "Unknown match");
    const key = String(match._id);
    const room = rooms.get(key) ?? new Set();
    rooms.set(key, room);
    room.add(ws);
    ws.once("close", () => {
      room.delete(ws);
      if (!room.size) rooms.delete(key);
    });
    ws.alias = id;
    ws.cursor = since;
    ws.pending = [];
    // Register before the first read. Pages can overlap post-commit broadcasts.
    while (ws.readyState === WebSocket.OPEN) {
      const rows = await replayBalls(key, ws.cursor, page);
      for (const ball of rows) send(ws, ball);
      if (rows.length < page) break;
      await new Promise(resolve => setImmediate(resolve));
    }
    for (const ball of ws.pending.sort((a, b) => a.seq - b.seq)) send(ws, ball);
    ws.pending = null;
  }

  function upgrade(req, socket, head) {
    if (req.url.startsWith("/socket.io/")) return;
    const reject = () => socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    const home = req.url === "/ws/feed";
    if (!home && req.url.split("?")[0] !== "/ws") return reject();
    if (req.headers.origin && process.env.CLIENT_URL && process.env.CLIENT_URL !== "*" &&
        req.headers.origin !== process.env.CLIENT_URL) return reject();
    if (home) return wss.handleUpgrade(req, socket, head, ws => subscribe(ws, null));
    const params = new URLSearchParams(req.url.split("?").slice(1).join("?"));
    const id = params.get("matchId");
    const cursor = params.get("since") ?? "0";
    if (params.getAll("matchId").length !== 1 || params.getAll("since").length > 1 ||
        (id !== "demo" && !/^[a-f\d]{24}$/i.test(id)) ||
        !/^\d+$/.test(cursor) || !Number.isSafeInteger(Number(cursor))) return reject();
    wss.handleUpgrade(req, socket, head, ws => {
      subscribe(ws, id, Number(cursor)).catch(() => ws.close(1011, "Replay failed"));
    });
  }
  server.on("upgrade", upgrade);
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    server.off("upgrade", upgrade);
    for (const ws of wss.clients) ws.terminate();
    rooms.clear();
    wss.close();
  }
  server.once("close", close);
  return {
    minCursor(key) {
      let cursor = Infinity;
      for (const ws of rooms.get(key) ?? []) if (!ws.pending) cursor = Math.min(cursor, ws.cursor);
      return cursor;
    },
    resetRoom(key) {
      for (const ws of rooms.get(key) ?? []) ws.terminate();
    },
    notifyHome() {
      for (const ws of wss.clients) {
        if (!ws.home || ws.readyState !== WebSocket.OPEN) continue;
        if (ws.bufferedAmount > maxBuffered) ws.terminate();
        else ws.send(JSON.stringify({ type: "feedUpdate" }));
      }
    },
    close() { server.off("close", close); close(); },
    publish(key, inserted, corrected) {
      for (const ws of rooms.get(key) ?? []) {
        if (ws.readyState !== WebSocket.OPEN) continue;
        for (const ball of inserted) {
          if (!ws.pending) send(ws, ball);
          else if (ws.pending.length < 2048) ws.pending.push(ball);
          else ws.terminate();
        }
        for (const ball of corrected) {
          if (ws.bufferedAmount > maxBuffered) { ws.terminate(); break; }
          ws.send(JSON.stringify({ ...ball, matchId: ws.alias, type: "correction" }));
        }
      }
    }
  };
}
