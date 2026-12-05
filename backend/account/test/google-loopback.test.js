import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { test } from "node:test";
import { startGoogleLoopback } from "../src/google-loopback.js";

async function freePort() {
  const probe = createServer(); probe.listen(0, "127.0.0.1"); await once(probe, "listening");
  const port = probe.address().port; await new Promise(resolve => probe.close(resolve)); return port;
}
test("legacy callback uses the account app and preserves OAuth query without exposing other APIs", async () => {
  const port = await freePort();
  const env = { NODE_ENV: "development", GOOGLE_CLIENT_ID: "synthetic", GOOGLE_CLIENT_SECRET: "synthetic", GOOGLE_REDIRECT_URI: `http://localhost:${port}/api/auth/google/callback`, GOOGLE_WEB_RETURN_URL: "http://localhost:5173/account" };
  const server = await startGoogleLoopback((req, res) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ url: req.url })); }, env, 3000);
  try {
    assert.equal(server.address().address, "127.0.0.1");
    for (const path of ["callback?state=synthetic-state&code=synthetic-code", "authorize?state=synthetic-state"]) {
      const response = await fetch(`http://127.0.0.1:${port}/api/auth/google/${path}`);
      assert.equal(response.status, 200); assert.equal((await response.json()).url, `/api/auth/google/${path}`);
    }
    for (const [method, path] of [["GET", "/api/admin/users"], ["GET", "/api/auth/me"], ["POST", "/api/auth/google/callback"]])
      assert.equal((await fetch(`http://127.0.0.1:${port}${path}`, { method })).status, 404);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
test("no extra callback listener in production or for HTTPS/nonlocal callback", async () => {
  for (const env of [
    { NODE_ENV: "production" },
    { NODE_ENV: "development", GOOGLE_REDIRECT_URI: "https://nutrimate.example/api/auth/google/callback" },
    { NODE_ENV: "development", GOOGLE_REDIRECT_URI: "http://example.com:8000/api/auth/google/callback" },
    { NODE_ENV: "development", GOOGLE_REDIRECT_URI: "http://localhost:3000/api/auth/google/callback" },
    { NODE_ENV: "development", GOOGLE_REDIRECT_URI: "http://localhost:5173/api/auth/google/callback", GOOGLE_WEB_RETURN_URL: "http://localhost:5173/account" },
  ]) assert.equal(await startGoogleLoopback(() => assert.fail("Unexpected request"), { GOOGLE_CLIENT_ID: "synthetic", GOOGLE_CLIENT_SECRET: "synthetic", ...env }, 3000), undefined);
  assert.equal(await startGoogleLoopback(() => assert.fail("Unexpected request"), { NODE_ENV: "development" }, 3000), undefined);
});
