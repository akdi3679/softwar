import { Hono } from "hono";
import { eq, desc } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { MiddlewareHandler } from "hono";

import { db } from "../../db/index.js";
import { staffAccounts } from "./schema.js";
import { accounts } from "../auth/schema.js";
import { recoveryCases } from "../recovery/schema.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { signSessionJWT, verifySessionJWT } from "../auth/jwt.js";

export const opsRouter = new Hono();

// Staff auth middleware
const requireStaff: MiddlewareHandler = async (c, next) => {
  const header = c.req.header("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return c.json({ error: "AuthorizationError" }, 401);

  const payload = await verifySessionJWT(token);
  if (!payload || (payload as any).role !== "staff") {
    return c.json({ error: "AuthorizationError", detail: "invalid staff token" }, 401);
  }

  c.set("staffId", (payload as any).staffId);
  c.set("staffRole", (payload as any).role);
  await next();
};

// POST /ops/auth/login
opsRouter.post("/auth/login", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = z.object({
    email: z.string().email(),
    password: z.string(),
  }).safeParse(body);

  if (!parsed.success) {
    return c.json({ error: "ValidationError", detail: parsed.error.issues }, 400);
  }

  const [staff] = await db.select().from(staffAccounts)
    .where(eq(staffAccounts.email, parsed.data.email))
    .limit(1);

  if (!staff) return c.json({ error: "AuthorizationError" }, 401);

  const valid = await verifyPassword(staff.passwordHash, parsed.data.password);
  if (!valid) return c.json({ error: "AuthorizationError" }, 401);

  if (!staff.mfaEnrolled) {
    return c.json({ error: "AuthorizationError", detail: "MFA not enrolled" }, 401);
  }

  const token = await signSessionJWT({
    staffId: staff.id,
    role: "staff",
    sessionId: randomUUID(),
  } as any);

  return c.json({ access_token: token, expires_in: 900, token_type: "Bearer" });
});

// GET /ops/signups — list recent customer signups
opsRouter.get("/signups", requireStaff, async (c) => {
  const rows = await db.select({
    id: accounts.id,
    email: accounts.email,
    createdAt: accounts.createdAt,
  }).from(accounts).orderBy(desc(accounts.createdAt)).limit(100);

  return c.json(rows.map(r => ({
    account_id: r.id,
    email: r.email,
    created_at: r.createdAt.toISOString(),
  })));
});

// POST /ops/recovery/:id/approve
opsRouter.post("/recovery/:id/approve", requireStaff, async (c) => {
  const caseId = c.req.param("id");
  const staffId = c.get("staffId") as string;

  const [recoveryCase] = await db.select().from(recoveryCases)
    .where(eq(recoveryCases.id, caseId))
    .limit(1);

  if (!recoveryCase) {
    return c.json({ error: "NotFoundError", detail: "recovery case not found" }, 404);
  }

  if (recoveryCase.state !== "pending" && recoveryCase.state !== "waiting") {
    return c.json({ error: "ConflictError", detail: "recovery case not in approvable state" }, 409);
  }

  const now = new Date();
  if (recoveryCase.waitingUntil && now < recoveryCase.waitingUntil) {
    return c.json({ error: "ConflictError", detail: "48h waiting period not yet elapsed" }, 409);
  }

  // Add approval
  const approvals = (recoveryCase.approvals as any[]) || [];
  approvals.push({ approverId: staffId, approvedAt: now.toISOString() });

  // For v1 solo, 1 approval is enough (quorum = 1)
  await db.update(recoveryCases)
    .set({ 
      state: "completed", 
      approvedAt: now,
      completedAt: now,
      approvals,
      cooldownUntil: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000) // 7 days cooling-off
    })
    .where(eq(recoveryCases.id, caseId));

  return c.json({ success: true, message: "Recovery case approved and completed. 7-day cooling-off period started." });
});

// GET /ops/recovery/pending — List pending recovery cases for the queue
opsRouter.get("/recovery/pending", requireStaff, async (c) => {
  const cases = await db.select().from(recoveryCases)
    .where(eq(recoveryCases.state, "pending"))
    .orderBy(recoveryCases.requestedAt);
    
  return c.json(cases.map((c: any) => ({
    id: c.id,
    project_id: c.projectId,
    requested_at: c.requestedAt.toISOString(),
    waiting_until: c.waitingUntil?.toISOString(),
    reason: c.reason,
  })));
});

// Seed initial staff account (for dev)
export async function seedStaffIfEmpty(): Promise<void> {
  const existing = await db.select({ id: staffAccounts.id }).from(staffAccounts).limit(1);
  if (existing.length > 0) return;

  const passwordHash = await hashPassword("owner-dev-password");
  await db.insert(staffAccounts).values({
    id: randomUUID(),
    email: "owner@platform.local",
    passwordHash,
    role: "owner",
    mfaEnrolled: true, // Dev bypass
  });
}
