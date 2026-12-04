import { randomUUID } from "node:crypto";
import { ApiError, invalid } from "./errors.js";

const uuid = (value) => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const expiresAt = (value) => new Date(Number(value)).toISOString();

export function registerMotionLeases(app, store, now) {
  const { db } = store;
  const active = (user) => db.prepare("SELECT * FROM motion_leases WHERE user_id=? AND expires_at>?").get(user, now());

  app.get("/api/v1/motion-leases/current", async (req, res) => {
    const row = await active(req.userId);
    res.json({ data: row ? { captureId: row.capture_id, draftId: row.draft_id, expiresAt: expiresAt(row.expires_at) } : null });
  });

  app.post("/api/v1/motion-leases", async (req, res) => {
    const body = req.body;
    if (!body || Object.keys(body).some((key) => !["captureId", "controllerId", "draftId", "draftRevision"].includes(key))
      || !uuid(body.captureId) || !uuid(body.controllerId)) {
      throw invalid("captureId", "Cần phiên ghi camera và thiết bị điều khiển hợp lệ.");
    }
    if (body.draftId != null && (!uuid(body.draftId) || !Number.isSafeInteger(body.draftRevision) || body.draftRevision < 1)
      || body.draftId == null && body.draftRevision != null) {
      throw invalid("draftId", "Cần mã nháp và phiên bản hợp lệ cùng nhau.");
    }
    const data = await db.write(req.userId, async () => {
      const previous = await active(req.userId);
      if (previous && (previous.capture_id !== body.captureId || previous.controller_id !== body.controllerId)) {
        throw new ApiError(409, "CAMERA_CONTROLLED_ELSEWHERE", "Tài khoản đang có hiệp camera trên thiết bị khác. Kết thúc hiệp đó hoặc chờ phiên điều khiển hết hạn.");
      }
      if (body.draftId) {
        const draft = await store.draft(req.userId, body.draftId);
        if (draft.revision !== body.draftRevision) {
          throw new ApiError(409, "REVISION_CONFLICT", "Bản nháp đã thay đổi; mở lại bản mới trước khi ghi camera.");
        }
      }
      const token = previous?.lease_token ?? randomUUID();
      const expires = now() + 120000;
      await db.prepare(`INSERT INTO motion_leases VALUES(?,?,?,?,?,?) AS incoming
        ON DUPLICATE KEY UPDATE capture_id=incoming.capture_id,controller_id=incoming.controller_id,
        lease_token=incoming.lease_token,draft_id=incoming.draft_id,expires_at=incoming.expires_at`)
        .run(req.userId, body.captureId, body.controllerId, token, body.draftId ?? null, expires);
      return { captureId: body.captureId, leaseToken: token, expiresAt: expiresAt(expires) };
    });
    res.json({ data });
  });

  app.put("/api/v1/motion-leases/:captureId", async (req, res) => {
    const data = await db.write(req.userId, async () => {
      const row = await active(req.userId);
      if (!row || row.capture_id !== req.params.captureId || req.get("X-Motion-Lease") !== row.lease_token) {
        throw new ApiError(409, "CAMERA_LEASE_LOST", "Phiên điều khiển camera đã hết hạn. Tạm dừng và kết nối lại trước khi tiếp tục.");
      }
      const expires = now() + 120000;
      await db.prepare("UPDATE motion_leases SET expires_at=? WHERE user_id=? AND lease_token=?").run(expires, req.userId, row.lease_token);
      return { captureId: row.capture_id, leaseToken: row.lease_token, expiresAt: expiresAt(expires) };
    });
    res.json({ data });
  });

  app.delete("/api/v1/motion-leases/:captureId", async (req, res) => {
    await db.write(req.userId, () => db.prepare("DELETE FROM motion_leases WHERE user_id=? AND capture_id=? AND lease_token=?")
      .run(req.userId, req.params.captureId, req.get("X-Motion-Lease") ?? ""));
    res.json({ data: { released: true } });
  });
}
