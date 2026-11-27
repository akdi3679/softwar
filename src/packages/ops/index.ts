import { Hono } from "hono";
import { eq, desc } from "drizzle-orm";
import { db } from "../../db/index.js";
import { staffAccounts } from "./schema.js";
import { accounts } from "../auth/schema.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { signSessionJWT, verifySessionJWT } from "../auth/jwt.js";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { MiddlewareHandler } from "hono";

export const opsRouter = new Hono();

// Staff auth middleware
const requireStaff: MiddlewareHandler = async (c, next) => {
  const header = c.req.header("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return c.json({ error: "AuthorizationError" }, 401);

  const payload = await verifySessionJWT(token);
  if (!payload || payload.role !== "staff") {
    return c.json({ error: "AuthorizationError", detail: "invalid staff token" }, 401);
  }

  c.set("staffId", payload.staffId);
  c.set("staffRole", payload.role);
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

// GET /ops/signups â€” list recent customer signups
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
