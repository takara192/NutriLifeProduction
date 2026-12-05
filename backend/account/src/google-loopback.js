import { createServer } from "node:http";

// Local compatibility for OAuth clients registered before the Express consolidation.
// Production receives OAuth through its public HTTPS reverse proxy.
export async function startGoogleLoopback(accountApp, env, apiPort) {
  if (env.NODE_ENV !== "development" || !env.GOOGLE_CLIENT_ID?.trim() || !env.GOOGLE_CLIENT_SECRET?.trim()) return undefined;
  let callback, web;
  try {
    callback = new URL(env.GOOGLE_REDIRECT_URI || "http://localhost:8000/api/auth/google/callback");
    web = new URL(env.GOOGLE_WEB_RETURN_URL || "http://localhost:5173/account");
  } catch { return undefined; }
  if (callback.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(callback.hostname)
    || callback.username || callback.password || callback.search || callback.hash
    || callback.pathname !== "/api/auth/google/callback") return undefined;
  const port = Number(callback.port || 80);
  if (port === Number(apiPort) || callback.origin === web.origin) return undefined;
  const allowed = new Set(["/api/auth/google/callback", "/api/auth/google/authorize"]);
  const server = createServer((req, res) => {
    const path = (req.url ?? "").split("?", 1)[0];
    if (req.method !== "GET" || !allowed.has(path)) {
      res.writeHead(404, { "Cache-Control": "no-store" }); res.end(); return;
    }
    accountApp(req, res);
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => { server.off("error", reject); resolve(); });
  });
  return server;
}
