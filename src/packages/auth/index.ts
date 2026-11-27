import { Hono } from "hono";
import { randomUUID, randomBytes } from "node:crypto";
import { z } from "zod";
import { eq , and, gt   } from "drizzle-orm";
import { db } from "../../db/index.js";
import { appendAudit, nowZ } from "../../audit/chain.js";
import { accounts, accountContacts, sessions, totpSecrets, devices, deviceChallenges } from "./schema.js";
import { hashPassword, verifyPassword, MIN_PASSWORD_LENGTH } from "./password.js";
import { enrollMfa } from "./mfa.js";

import type { MiddlewareHandler } from "hono";

const CreateAccount = z.object({
  email: z.string().email().max(254),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(256),
});

const Login = z.object({
  email: z.string().email(),
  password: z.string(),
});

export const authRouter = new Hono();

authRouter.post("/accounts", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = CreateAccount.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "ValidationError", detail: parsed.error.issues }, 400);
  }
  const { email, password } = parsed.data;
  const id = randomUUID();
  const passwordHash = await hashPassword(password);
  const now = nowZ();

  try {
    await db.transaction(async (tx) => {
      await tx.insert(accounts).values({ id, email, passwordHash, mfaEnrolled: false });
      await tx.insert(accountContacts).values({
        id: randomUUID(),
        accountId: id,
        kind: "email",
        value: email,
        isSignup: true,
      });
      await appendAudit(tx, {
        event_sequence: null,
        entity_type: "account",
        entity_id: id,
        action: "create",
        actor_id: `account:${id}`,
        payload: { email },
        created_at: now,
      });
    });
  } catch (e: any) {
    const pgCode = e?.cause?.code ?? e?.code;
    if (String(pgCode) === "23505") {
      return c.json({ error: "ConflictError", detail: "email already registered" }, 409);
    }
    throw e;
  }

  return c.json({ account_id: id, email, mfa_enrolled: false }, 201);
});

authRouter.post("/accounts/mfa/enroll", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = z.object({ account_id: z.string().min(1) }).safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "ValidationError", detail: parsed.error.issues }, 400);
  }
  const accountId = parsed.data.account_id;

  const account = await db.query.accounts.findFirst({ where: eq(accounts.id, accountId) });
  if (!account) return c.json({ error: "NotFoundError", detail: "no such account" }, 404);

  const secret = await enrollMfa(accountId);
  return c.json({
    secret,
    qrUri: `otpauth://totp/FoodLab:${account.email}?secret=${secret}&issuer=FoodLab`,
    mfa_enrolled: true,
  }, 201);
});

authRouter.post("/accounts/sessions", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = Login.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "ValidationError", detail: parsed.error.issues }, 400);
  }
  const { email, password } = parsed.data;

  const account = await db.query.accounts.findFirst({ where: eq(accounts.email, email) });
  if (!account) return c.json({ error: "AuthorizationError" }, 401);

  const valid = await verifyPassword(account.passwordHash, password);
  if (!valid) return c.json({ error: "AuthorizationError" }, 401);

  // ADR-010: no password-only accounts allowed.
  if (!account.mfaEnrolled) {
    return c.json({ error: "AuthorizationError", detail: "MFA not enrolled" }, 401);
  }

  const sessionId = randomUUID();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

  await db.insert(sessions).values({
    id: sessionId,
    accountId: account.id,
    deviceId: "pending",
    token,
    expiresAt,
  });

  return c.json({ session_id: sessionId, token, expires_at: expiresAt.toISOString() }, 201);
});





/** Cloud sessions gate Cloud API calls ONLY (ADR-010, Principle 12). */
export const requireAccount: MiddlewareHandler = async (c, next) => {
  const header = c.req.header("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return c.json({ error: "AuthorizationError" }, 401);
  const [s] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.token, token), gt(sessions.expiresAt, new Date())))
    .limit(1);
  if (!s) return c.json({ error: "AuthorizationError" }, 401);
  c.set("accountId", s.accountId);
  await next();
};

authRouter.post("/devices/register", requireAccount, async (c) => {
  const accountId = c.get("accountId") as string;
  const body = await c.req.json().catch(() => null);
  const parsed = z.object({
    signing_pubkey: z.string().min(1),
    encryption_pubkey: z.string().min(1),
  }).safeParse(body);

  if (!parsed.success) {
    return c.json({ error: "ValidationError", detail: parsed.error.issues }, 400);
  }

  const deviceId = randomUUID();
  await db.insert(devices).values({
    id: deviceId,
    accountId,
    signingPubkey: parsed.data.signing_pubkey,
    encryptionPubkey: parsed.data.encryption_pubkey,
  });

  return c.json({ device_id: deviceId }, 201);
});





// --- Device Challenge & Verify (ADR-010) ---

authRouter.post("/devices/:id/challenge", async (c) => {
  const deviceId = c.req.param("id");
  
  // Verify device exists
  const [device] = await db.select().from(devices).where(eq(devices.id, deviceId)).limit(1);
  if (!device) {
    return c.json({ error: "NotFoundError", detail: "device not found" }, 404);
  }

  // Generate a cryptographically secure random nonce (32 bytes)
  const nonceBytes = randomBytes(32);
  const nonce = nonceBytes.toString("base64url");
  const challengeId = randomUUID();
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes

  await db.insert(deviceChallenges).values({
    id: challengeId,
    deviceId,
    nonce,
    expiresAt,
  });

  return c.json({ challenge_id: challengeId, nonce }, 200);
});

authRouter.post("/devices/:id/verify", async (c) => {
  const deviceId = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const parsed = z.object({
    challenge_id: z.string().min(1),
    nonce: z.string().min(1),
    signature: z.string().min(1), // base64url Ed25519 signature of the nonce
  }).safeParse(body);

  if (!parsed.success) {
    return c.json({ error: "ValidationError", detail: parsed.error.issues }, 400);
  }

  // 1. Fetch device and its public key
  const [device] = await db.select().from(devices).where(eq(devices.id, deviceId)).limit(1);
  if (!device) {
    return c.json({ error: "NotFoundError", detail: "device not found" }, 404);
  }

  // 2. Fetch and validate the challenge
  const [challenge] = await db.select().from(deviceChallenges).where(eq(deviceChallenges.id, parsed.data.challenge_id)).limit(1);
  if (!challenge || challenge.deviceId !== deviceId) {
    return c.json({ error: "AuthorizationError", detail: "invalid challenge" }, 401);
  }
  if (challenge.expiresAt < new Date()) {
    await db.delete(deviceChallenges).where(eq(deviceChallenges.id, challenge.id));
    return c.json({ error: "AuthorizationError", detail: "challenge expired" }, 401);
  }
  if (challenge.nonce !== parsed.data.nonce) {
    return c.json({ error: "AuthorizationError", detail: "nonce mismatch" }, 401);
  }

  // 3. Verify the Ed25519 signature
  try {
    const { verify } = await import("node:crypto"); // Use Node's native crypto for Ed25519
    const pubKeyObj = { key: device.signingPubkey, format: "pem", type: "spki" } as const;
    const sigBuffer = Buffer.from(parsed.data.signature, "base64url");
    const nonceBuffer = Buffer.from(parsed.data.nonce, "base64url");

    const isValid = verify(
      null, // algorithm is inferred from the key
      nonceBuffer,
      pubKeyObj,
      sigBuffer
    );

    if (!isValid) {
      return c.json({ error: "AuthorizationError", detail: "invalid signature" }, 401);
      }

    // 4. Success: Invalidate the challenge and mark device as verified (optional, or just return success)
    await db.delete(deviceChallenges).where(eq(deviceChallenges.id, challenge.id));

    return c.json({ 
      verified: true, 
      message: "Device successfully authenticated" 
    }, 200);

  } catch (err) {
    return c.json({ error: "AuthorizationError", detail: "signature verification failed" }, 401);
 a  }
});


