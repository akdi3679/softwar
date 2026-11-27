import { SignJWT, jwtVerify } from "jose";
import { env } from "../../env.js";

const secret = new TextEncoder().encode(env.SESSION_SECRET);

export interface SessionPayload {
  accountId: string;
  deviceId: string;
  sessionId: string;
}

export async function signSessionJWT(payload: SessionPayload, expiresIn = "15m"): Promise<string> {
  return new SignJWT(payload as any)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(secret);
}

export async function verifySessionJWT(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secret);
    return payload as unknown as SessionPayload;
  } catch {
    return null;
  }
}
