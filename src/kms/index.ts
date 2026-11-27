import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { db } from "../db/index.js";
import { kmsKeys } from "./schema.js";
import { eq } from "drizzle-orm";
import { env } from "../env.js";

export interface EscrowKeypair {
  keyId: string;
  algorithm: "x25519";
  publicKeyHex: string;
}

/** ADR-022 §2. Production implementation is an HSM; this is the dev adapter. */
export interface KeyCustody {
  generateEscrowKeypair(): Promise<EscrowKeypair>;
}

function masterKey(): Buffer {
  const k = Buffer.from(env.CLOUD_MASTER_KEY, "hex");
  if (k.length !== 32) throw new Error("CLOUD_MASTER_KEY must be 32 bytes of hex");
  return k;
}

function seal(plain: Buffer): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", masterKey(), iv);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
}

export function unseal(sealed: string): Buffer {
  const b = Buffer.from(sealed, "base64");
  const d = createDecipheriv("aes-256-gcm", masterKey(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]);
}

export class SoftwareKeyCustody implements KeyCustody {
  async generateEscrowKeypair(): Promise<EscrowKeypair> {
    const { generateKeyPairSync } = await import("node:crypto");
    const { publicKey, privateKey } = generateKeyPairSync("x25519");
    const pubRaw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
    const privRaw = privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32);

    const keyId = randomUUID();
    await db.insert(kmsKeys).values({
      keyId,
      algorithm: "x25519",
      wrappedPrivateKey: seal(privRaw),
    });
    return { keyId, algorithm: "x25519", publicKeyHex: pubRaw.toString("hex") };
  }
}

export const keyCustody: KeyCustody = new SoftwareKeyCustody();