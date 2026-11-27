import { pgSchema, text, timestamp } from "drizzle-orm/pg-core";

export const kmsSchema = pgSchema("kms");

/**
 * DEV ONLY software-backed KMS adapter. In production this table is unused:
 * the HSM holds the material and only the handle is returned (ADR-022 §2).
 */
export const kmsKeys = kmsSchema.table("keys", {
  keyId: text("key_id").primaryKey(),
  algorithm: text("algorithm").notNull(),
  wrappedPrivateKey: text("wrapped_private_key").notNull(), // AES-256-GCM, base64
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});