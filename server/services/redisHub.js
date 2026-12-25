import Redis from "ioredis";
import { randomUUID } from "node:crypto";

// Atomic rolling window using Redis time, shared by both HTTP servers.
const reserve = `
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - 10000)
if redis.call('ZCARD', KEYS[1]) >= 5 then return 0 end
redis.call('ZADD', KEYS[1], now, ARGV[1])
redis.call('PEXPIRE', KEYS[1], 10000)
return 1`;

export async function createHub(url, channel, receive, lost, Client = Redis) {
  const source = randomUUID();
  const pub = new Client(url, { lazyConnect: true, enableOfflineQueue: false,
    autoResendUnfulfilledCommands: false, maxRetriesPerRequest: 1, commandTimeout: 4000 });
  const sub = pub.duplicate();
  const seen = new Set();
  let closed = false, timer;
  const close = () => {
    closed = true;
    clearInterval(timer);
    sub.disconnect();
    pub.disconnect();
  };
  for (const client of [pub, sub]) {
    client.on("error", () => console.warn("Redis hub connection error"));
    // Pub/sub cannot replay a disconnected interval. Restart and let clients resume from Mongo.
    client.on("close", () => { if (!closed) lost(); });
  }
  sub.on("message", (topic, raw) => {
    if (topic !== channel) return;
    try {
      const packet = JSON.parse(raw);
      if (packet.source === source || !packet.id || seen.has(packet.id)) return;
      seen.add(packet.id);
      if (seen.size > 4096) seen.delete(seen.values().next().value);
      receive(packet.kind, packet.data);
    } catch { console.warn("Invalid Redis hub event"); }
  });
  try {
    await Promise.all([pub.connect(), sub.connect()]);
    await sub.subscribe(channel);
  } catch {
    close();
    throw new Error("Redis hub unavailable");
  }
  return {
    close,
    async releaseWorker() {
      clearInterval(timer);
      await pub.eval("if redis.call('GET',KEYS[1]) == ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0", 1, channel + ":worker", source)
        .catch(() => {}); // Otherwise the lease expires.
    },
    async claimWorker() {
      const key = channel + ":worker";
      if (!await pub.set(key, source, "PX", 30000, "NX")) return false;
      timer = setInterval(async () => {
        try {
          const renewed = await pub.eval("if redis.call('GET',KEYS[1]) == ARGV[1] then return redis.call('PEXPIRE',KEYS[1],30000) end return 0", 1, key, source);
          if (!renewed && !closed) lost();
        } catch { if (!closed) lost(); }
      }, 8000);
      timer.unref();
      return true;
    },
    reserveChat(user) {
      return pub.eval(reserve, 1, channel + ":chat:" + user, randomUUID());
    },
    send(kind, data) {
      const raw = JSON.stringify({ source, id: randomUUID(), kind, data });
      return pub.publish(channel, raw).catch(() => { if (!closed) lost(); });
    }
  };
}
