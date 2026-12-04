import type { Request } from "express";

type Credentials = { headers: Record<string, string>; bearer: boolean };
type Identity = { id: string; timezone: string };

export type AccountAccess = {
  verify: (credentials: Credentials) => Promise<Identity | null>;
  profile: (userId: string) => Promise<{ dietary_preferences: string[]; allergies: string[]; weight_kg?: number | null }>;
  activeGoal: (userId: string, date: string) => Promise<{ id: string; effective_date: string; calories_target: number } | null>;
};

export function accountCredentials(req: Request): Credentials | null {
  const authorization = req.get("authorization");
  if (authorization) return /^Bearer [^\s]+$/i.test(authorization) ? { headers: { Authorization: authorization }, bearer: true } : null;
  const cookie = req.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith("nutrimate_session="));
  return cookie ? { headers: { Cookie: cookie }, bearer: false } : null;
}

export function accountWriteAllowed(req: Request, credentials: Credentials) {
  return credentials.bearer || ["GET", "HEAD", "OPTIONS"].includes(req.method)
    || (req.get("x-nutrimate-client") === "web" && req.get("sec-fetch-site") !== "cross-site");
}

export async function callAccount(path: string, credentials: Credentials) {
  const origin = process.env.ACCOUNT_API_URL;
  if (!origin) throw new Error("ACCOUNT_API_URL is required for the shared session.");
  return fetch(new URL(path, origin), { headers: credentials.headers, signal: AbortSignal.timeout(5000), redirect: "error" });
}

export async function verifyAccount(credentials: Credentials): Promise<Identity | null> {
  const response = await callAccount("/api/auth/me", credentials);
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error("Account service could not verify the session.");
  const body = await response.json();
  if (typeof body?.id !== "string") throw new Error("Account service returned an invalid identity.");
  return accountIdentity(body.id, body.timezone);
}

export function accountIdentity(userId: string, timezone = "Asia/Ho_Chi_Minh"): Identity {
  const compact = userId.replaceAll("-", "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(compact)) throw new Error("Account service returned an unsupported identity.");
  const id = [compact.slice(0, 8), compact.slice(8, 12), compact.slice(12, 16), compact.slice(16, 20), compact.slice(20)].join("-");
  return { id, timezone: timezone || "Asia/Ho_Chi_Minh" };
}
