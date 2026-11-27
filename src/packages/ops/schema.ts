import { pgSchema, text, timestamp, boolean } from "drizzle-orm/pg-core";

export const opsSchema = pgSchema("ops");

export const staffAccounts = opsSchema.table("staff_accounts", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull().default("support-read"), // owner | ops | support-read
  mfaEnrolled: boolean("mfa_enrolled").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});