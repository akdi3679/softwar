import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { eq, and, desc, lt } from "drizzle-orm";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { z } from "zod";
import type { MiddlewareHandler } from "hono";

import { db } from "../../db/index.js";
import { staffAccounts, staffSessions } from "./schema.js";
import { accounts } from "../auth/schema.js";
import { recoveryCases } from "../recovery/schema.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { signSessionJWT, verifySessionJWT } from "../auth/jwt.js";

export const opsRouter = new Hono();

const requireCsrf: MiddlewareHandler = async (c, next) => {
  const csrfCookie = getCookie(c, "csrf_token");
  const csrfHeader = c.req.header("x-csrf-token");
  if (!csrfCookie || !csrfHeader || csrfCookie !== csrfHeader) {
    return c.json({ error: "CSRFValidationError" }, 403);
  }
  await next();
};

const requireStaff: MiddlewareHandler = async (c, next) => {
  const token = getCookie(c, "token");
  if (!token) return c.json({ error: "AuthorizationError" }, 401);

  const payload = await verifySessionJWT(token);
  if (!payload || (payload as any).role !== "staff") {
    return c.json({ error: "AuthorizationError", detail: "invalid staff token" }, 401);
  }

  const staffId = (payload as any).staffId;
  const refreshToken = getCookie(c, "refresh_token");

  if (refreshToken) {
    const [session] = await db.select().from(staffSessions)
      .where(eq(staffSessions.refreshToken, refreshToken))
      .limit(1);

    if (session) {
      const clientIp = c.req.header("x-forwarded-for")?.split(",")[0].trim() || "unknown";
      const userAgent = c.req.header("user-agent") || "unknown";
      const deviceHash = createHash("sha256").update(userAgent).digest("hex").slice(0, 16);

      if (session.ipAddress && session.ipAddress !== "unknown" && session.ipAddress !== clientIp) {
        console.error(`[SECURITY] IP mismatch for staff ${staffId}. Expected: ${session.ipAddress}, Got: ${clientIp}`);
        await db.update(staffSessions).set({ isRevoked: true }).where(eq(staffSessions.tokenFamily, session.tokenFamily));
        deleteCookie(c, "token", { path: "/" });
        deleteCookie(c, "refresh_token", { path: "/" });
        deleteCookie(c, "csrf_token", { path: "/" });
        return c.json({ error: "SecurityViolation", detail: "IP address changed" }, 401);
      }

      if (session.deviceFingerprint && session.deviceFingerprint !== deviceHash) {
        console.error(`[SECURITY] Device mismatch for staff ${staffId}`);
        await db.update(staffSessions).set({ isRevoked: true }).where(eq(staffSessions.tokenFamily, session.tokenFamily));
        deleteCookie(c, "token", { path: "/" });
        deleteCookie(c, "refresh_token", { path: "/" });
        deleteCookie(c, "csrf_token", { path: "/" });
        return c.json({ error: "SecurityViolation", detail: "Device changed" }, 401);
      }

      if (session.isRevoked) {
        deleteCookie(c, "token", { path: "/" });
        deleteCookie(c, "refresh_token", { path: "/" });
        deleteCookie(c, "csrf_token", { path: "/" });
        return c.json({ error: "AuthorizationError", detail: "session revoked" }, 401);
      }
    }
  }

  c.set("staffId", staffId);
  c.set("staffRole", (payload as any).role);
  await next();
};

opsRouter.post("/auth/login", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = z.object({ email: z.string().email(), password: z.string() }).safeParse(body);
  if (!parsed.success) return c.json({ error: "ValidationError" }, 400);

  const [staff] = await db.select().from(staffAccounts).where(eq(staffAccounts.email, parsed.data.email)).limit(1);
  if (!staff) return c.json({ error: "AuthorizationError" }, 401);

  const valid = await verifyPassword(staff.passwordHash, parsed.data.password);
  if (!valid) return c.json({ error: "AuthorizationError" }, 401);
  if (!staff.mfaEnrolled) return c.json({ error: "AuthorizationError", detail: "MFA not enrolled" }, 401);

  const accessToken = await signSessionJWT({ staffId: staff.id, role: staff.role, sessionId: randomUUID() });
  const refreshToken = randomBytes(32).toString("base64url");
  const csrfToken = randomBytes(32).toString("base64url");
  const tokenFamily = randomUUID();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const clientIp = c.req.header("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  const userAgent = c.req.header("user-agent") || "unknown";
  const deviceHash = createHash("sha256").update(userAgent).digest("hex").slice(0, 16);

  await db.insert(staffSessions).values({
    id: randomUUID(),
    staffId: staff.id,
    refreshToken,
    tokenFamily,
    isRevoked: false,
    expiresAt,
    ipAddress: clientIp,
    deviceFingerprint: deviceHash,
  });

  setCookie(c, "token", accessToken, { path: "/", httpOnly: true, sameSite: "Lax", maxAge: 900 });
  setCookie(c, "refresh_token", refreshToken, { path: "/", httpOnly: true, sameSite: "Lax", maxAge: 7 * 24 * 60 * 60 });
  setCookie(c, "csrf_token", csrfToken, { path: "/", httpOnly: false, sameSite: "Lax", maxAge: 7 * 24 * 60 * 60 });
  
  return c.json({ success: true });
});

opsRouter.post("/auth/refresh", async (c) => {
  const refreshToken = getCookie(c, "refresh_token");
  if (!refreshToken) return c.json({ error: "Unauthorized" }, 401);

  const [session] = await db.select().from(staffSessions)
    .where(and(eq(staffSessions.refreshToken, refreshToken), eq(staffSessions.isRevoked, false)))
    .limit(1);

  if (!session || session.expiresAt < new Date()) {
    deleteCookie(c, "token", { path: "/" });
    deleteCookie(c, "refresh_token", { path: "/" });
    deleteCookie(c, "csrf_token", { path: "/" });
    return c.json({ error: "Unauthorized" }, 401);
  }

  const clientIp = c.req.header("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  const userAgent = c.req.header("user-agent") || "unknown";
  const deviceHash = createHash("sha256").update(userAgent).digest("hex").slice(0, 16);

  if (session.ipAddress && session.ipAddress !== "unknown" && session.ipAddress !== clientIp) {
    console.error(`[SECURITY] IP mismatch on refresh for family ${session.tokenFamily}`);
    await db.update(staffSessions).set({ isRevoked: true }).where(eq(staffSessions.tokenFamily, session.tokenFamily));
    deleteCookie(c, "token", { path: "/" });
    deleteCookie(c, "refresh_token", { path: "/" });
    deleteCookie(c, "csrf_token", { path: "/" });
    return c.json({ error: "Unauthorized", detail: "IP changed" }, 401);
  }

  if (session.deviceFingerprint && session.deviceFingerprint !== deviceHash) {
    console.error(`[SECURITY] Device mismatch on refresh for family ${session.tokenFamily}`);
    await db.update(staffSessions).set({ isRevoked: true }).where(eq(staffSessions.tokenFamily, session.tokenFamily));
    deleteCookie(c, "token", { path: "/" });
    deleteCookie(c, "refresh_token", { path: "/" });
    deleteCookie(c, "csrf_token", { path: "/" });
    return c.json({ error: "Unauthorized", detail: "Device changed" }, 401);
  }

  if (session.reusedAt) {
    console.error(`[SECURITY] Refresh token reuse detected for family ${session.tokenFamily}`);
    await db.update(staffSessions).set({ isRevoked: true }).where(eq(staffSessions.tokenFamily, session.tokenFamily));
    deleteCookie(c, "token", { path: "/" });
    deleteCookie(c, "refresh_token", { path: "/" });
    deleteCookie(c, "csrf_token", { path: "/" });
    return c.json({ error: "Unauthorized", detail: "Session revoked" }, 401);
  }

  await db.update(staffSessions).set({ reusedAt: new Date() }).where(eq(staffSessions.id, session.id));

  const newRefreshToken = randomBytes(32).toString("base64url");
  const newCsrfToken = randomBytes(32).toString("base64url");
  const newExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await db.insert(staffSessions).values({
    id: randomUUID(),
    staffId: session.staffId,
    refreshToken: newRefreshToken,
    tokenFamily: session.tokenFamily,
    isRevoked: false,
    expiresAt: newExpiresAt,
    ipAddress: session.ipAddress,
    deviceFingerprint: session.deviceFingerprint,
  });

  const newAccessToken = await signSessionJWT({ staffId: session.staffId, role: "staff", sessionId: randomUUID() });

  setCookie(c, "token", newAccessToken, { path: "/", httpOnly: true, sameSite: "Lax", maxAge: 900 });
  setCookie(c, "refresh_token", newRefreshToken, { path: "/", httpOnly: true, sameSite: "Lax", maxAge: 7 * 24 * 60 * 60 });
  setCookie(c, "csrf_token", newCsrfToken, { path: "/", httpOnly: false, sameSite: "Lax", maxAge: 7 * 24 * 60 * 60 });

  return c.json({ success: true });
});

opsRouter.post("/auth/logout", async (c) => {
  const refreshToken = getCookie(c, "refresh_token");
  if (refreshToken) {
    const [session] = await db.select().from(staffSessions).where(eq(staffSessions.refreshToken, refreshToken)).limit(1);
    if (session) {
      await db.update(staffSessions).set({ isRevoked: true }).where(eq(staffSessions.tokenFamily, session.tokenFamily));
    }
  }
  deleteCookie(c, "token", { path: "/" });
  deleteCookie(c, "refresh_token", { path: "/" });
  deleteCookie(c, "csrf_token", { path: "/" });
  return c.json({ success: true });
});

opsRouter.get("/signups", requireStaff, async (c) => {
  const rows = await db.select({ id: accounts.id, email: accounts.email, createdAt: accounts.createdAt })
    .from(accounts).orderBy(desc(accounts.createdAt)).limit(100);
  return c.json(rows.map((r) => ({ account_id: r.id, email: r.email, created_at: r.createdAt.toISOString() })));
});

opsRouter.get("/recovery/pending", requireStaff, async (c) => {
  const cases = await db.select().from(recoveryCases).where(eq(recoveryCases.state, "pending"));
  return c.json(cases.map((rc: any) => ({ id: rc.id, project_id: rc.projectId, requested_at: rc.requestedAt.toISOString(), waiting_until: rc.waitingUntil?.toISOString(), reason: rc.reason })));
});

opsRouter.post("/recovery/:id/approve", requireStaff, requireCsrf, async (c) => {
  const caseId = c.req.param("id");
  const staffId = c.get("staffId") as string;
  const [rc] = await db.select().from(recoveryCases).where(eq(recoveryCases.id, caseId)).limit(1);
  if (!rc) return c.json({ error: "NotFoundError" }, 404);
  if (rc.state !== "pending" && rc.state !== "waiting") return c.json({ error: "ConflictError" }, 409);
  
  const now = new Date();
  if (rc.waitingUntil && now < rc.waitingUntil) return c.json({ error: "ConflictError", detail: "48h wait not elapsed" }, 409);

  const approvals = [...((rc as any).approvals || []), { approverId: staffId, approvedAt: now.toISOString() }];
  await db.update(recoveryCases).set({ state: "completed", approvedAt: now, completedAt: now, approvals, cooldownUntil: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000) }).where(eq(recoveryCases.id, caseId));
  
  return c.json({ success: true, message: "Recovery approved." });
});

export async function cleanupRevokedTokens(): Promise<void> {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const result = await db.delete(staffSessions)
    .where(and(eq(staffSessions.isRevoked, true), lt(staffSessions.expiresAt, thirtyDaysAgo)))
    .returning({ id: staffSessions.id });
  if (result.length > 0) console.log(`[CLEANUP] Supprimé ${result.length} tokens révoqués expirés`);
}

export async function cleanupExpiredTokens(): Promise<void> {
  const result = await db.delete(staffSessions)
    .where(lt(staffSessions.expiresAt, new Date()))
    .returning({ id: staffSessions.id });
  if (result.length > 0) console.log(`[CLEANUP] Supprimé ${result.length} tokens expirés`);
}

export async function seedStaffIfEmpty(): Promise<void> {
  const existing = await db.select({ id: staffAccounts.id }).from(staffAccounts).limit(1);
  if (existing.length > 0) return;
  const passwordHash = await hashPassword("owner-dev-password");
  await db.insert(staffAccounts).values({ id: randomUUID(), email: "owner@platform.local", passwordHash, role: "owner", mfaEnrolled: true });
}
