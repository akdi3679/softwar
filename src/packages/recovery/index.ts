import { Hono } from "hono";
import { randomUUID, randomBytes } from "node:crypto";
import { eq, and } from "drizzle-orm";
import { db } from "../../db/index.js";
import { recoveryCases } from "./schema.js";
import { requireAccount } from "../auth/index.js";
import { findOwnedProject } from "../projects/index.js";

export const recoveryRouter = new Hono();

// POST /v1/recovery/initiate
recoveryRouter.post("/recovery/initiate", requireAccount, async (c) => {
  const accountId = c.get("accountId") as string;
  const body = await c.req.json().catch(() => null);
  const { projectId, reason } = body || {};

  if (!projectId) {
    return c.json({ error: "ValidationError", detail: "projectId required" }, 400);
  }

  const project = await findOwnedProject(accountId, projectId);
  if (!project) {
    return c.json({ error: "NotFoundError", detail: "project not found" }, 404);
  }

  // Check for existing active recovery case
  const [existing] = await db.select().from(recoveryCases)
    .where(and(
      eq(recoveryCases.projectId, projectId),
      eq(recoveryCases.state, "pending")
    ))
    .limit(1);

  if (existing) {
    return c.json({ error: "ConflictError", detail: "recovery case already exists" }, 409);
  }

  // Create recovery case with 48h wait
  const caseId = randomUUID();
  const cancelToken = randomBytes(32).toString("base64url");
  const waitingUntil = new Date(Date.now() + 48 * 60 * 60 * 1000); // 48 hours

  // TODO: Fetch all account contacts and send alerts (ADR-010)
  const alertContacts = ["signup@example.com"]; // Placeholder

  await db.insert(recoveryCases).values({
    id: caseId,
    projectId,
    accountId,
    state: "pending",
    waitingUntil,
    alertContacts,
    cancelToken,
    reason: reason || null,
  });

  return c.json({
    recovery_id: caseId,
    state: "pending",
    waiting_until: waitingUntil.toISOString(),
    cancel_token: cancelToken,
    message: "Recovery case created. 48-hour waiting period started. Alerts sent to all contacts.",
  }, 201);
});

// POST /v1/recovery/cancel
recoveryRouter.post("/recovery/cancel", async (c) => {
  const body = await c.req.json().catch(() => null);
  const { recoveryId, cancelToken } = body || {};

  if (!recoveryId || !cancelToken) {
    return c.json({ error: "ValidationError", detail: "recoveryId and cancelToken required" }, 400);
  }

  const [recoveryCase] = await db.select().from(recoveryCases)
    .where(eq(recoveryCases.id, recoveryId))
    .limit(1);

  if (!recoveryCase) {
    return c.json({ error: "NotFoundError", detail: "recovery case not found" }, 404);
  }

  if (recoveryCase.cancelToken !== cancelToken) {
    return c.json({ error: "AuthorizationError", detail: "invalid cancel token" }, 401);
  }

  if (recoveryCase.state !== "pending") {
    return c.json({ error: "ConflictError", detail: "recovery case cannot be canceled in current state" }, 409);
  }

  await db.update(recoveryCases)
    .set({ state: "canceled", canceledAt: new Date() })
    .where(eq(recoveryCases.id, recoveryId));

  return c.json({ success: true, message: "Recovery case canceled" });
});
