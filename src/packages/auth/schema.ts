import { boolean, pgSchema, text, timestamp } from "drizzle-orm/pg-core";

export const authSchema = pgSchema("auth");

/** ADR-010. Password is Argon2id >= 64 MB. Second factor is mandatory. */
export const accounts = authSchema.table("accounts", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  mfaEnrolled: boolean("mfa_enrolled").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
/**
 * ADR-010 account contacts. The signup email is PERMANENT — it can never be
 * removed or replaced, including by support. Extra contacts take effect only
 * after a 7-day cooling-off; recovery alerts go to every active or
 * pending-removal contact.
 */
export const accountContacts = authSchema.table("account_contacts", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  kind: text("kind").notNull(),              // 'email' | 'phone'
  value: text("value").notNull(),
  isSignup: boolean("is_signup").notNull().default(false),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  /** Null = active. Set = the change takes effect at this instant. */
  pendingChangeAt: timestamp("pending_change_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});




export const sessions = authSchema.table("sessions", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  deviceId: text("device_id").notNull(),
  token: text("token").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const totpSecrets = authSchema.table("totp_secrets", {
  accountId: text("account_id").primaryKey(),
  secret: text("secret").notNull(), // base32-encoded
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});