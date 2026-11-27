
import { pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

export const projects = pgTable("projects", {
  projectId: text("project_id").primaryKey(),
  name: text("name").notNull(),
  businessType: text("business_type").notNull(),
  adminContact: text("admin_contact").notNull(),
  escrowPublicKey: text("escrow_public_key").notNull(),
  licenseState: text("license_state").notNull().default("trial"),
  licenseExpiresAt: timestamp("license_expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const projectDevices = pgTable("project_devices", {
  id: text("id").primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.projectId, { onDelete: "cascade" }),
  deviceId: text("device_id").notNull(),
  registeredAt: timestamp("registered_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  projectDeviceUnique: uniqueIndex("project_devices_project_device_unique").on(t.projectId, t.deviceId),
}));

export const projectsRelations = relations(projects, ({ many }) => ({
  devices: many(projectDevices),
}));

export const projectDevicesRelations = relations(projectDevices, ({ one }) => ({
  project: one(projects, {
    fields: [projectDevices.projectId],
    references: [projects.projectId],
  }),
}));
