import test from "node:test";
import assert from "node:assert/strict";

test("only Render production uses the rightmost forwarded IP", async t => {
  const env = { ...process.env, RENDER: "true", NODE_ENV: "production" };
  t.mock.property(process, "env", env);
  async function clientIP(mode) {
    const { app } = await import("../server.js?" + mode);
    const req = Object.create(app.request);
    req.socket = { remoteAddress: "10.0.0.1" };
    req.headers = { "x-forwarded-for": "192.0.2.99, 203.0.113.7" };
    return req.ip;
  }
  assert.equal(await clientIP("render"), "203.0.113.7");
  env.NODE_ENV = "development";
  assert.equal(await clientIP("local"), "10.0.0.1");
});
