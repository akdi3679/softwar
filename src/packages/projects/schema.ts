import { pgSchema, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

export const projectsSchema = pgSchema("projects");

/**
 * ADR-022 §2: at registration Cloud generates an Escrow keypair, stores the
 * PRIVATE half in the HSM/KMS, and returns only the PUBLIC half.
 * Therefore this table holds a key HANDLE + public key, never key material.
 */
export const projects = projectsSchema.table("projects", {
  projectId: text("project_id").primaryKey(),
  accountId: text("account_id").notNull(),
  name: text("name").notNull(),
  businessType: text("business_type").notNull(),
  adminLastName: text("admin_last_name").notNull(),
  state: text("state").notNull().default("active"), // active|suspended|deleted
  escrowKeyId: text("escrow_key_id").notNull(),
  escrowAlgorithm: text("escrow_algorithm").notNull(), // 'x25519'
  escrowPublicKey: text("escrow_public_key").notNull(), // 64 hex chars
  custodyMode: text("custody_mode").notNull().default("assisted"), // v1: assisted only (DEVIATIONS §2)
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const projectDevices = projectsSchema.table(
  "project_devices",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.projectId, { onDelete: "cascade" }),
    deviceId: text("device_id").notNull(),
    registeredAt: timestamp("registered_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    uniq: uniqueIndex("project_devices_project_device_unique").on(t.projectId, t.deviceId),
  }),
);