import { pgSchema, text, timestamp, jsonb, integer } from "drizzle-orm/pg-core";

export const billingSchema = pgSchema("billing");

/**
 * ADR-021: Plans are rows, not code branches.
 * Entitlements are enforced by what the Cloud will sign, never by `if plan == X` in the client.
 * `offered_in_milestone` controls which plans are selectable in a given milestone (e.g. v1-foodlab).
 */
export const plans = billingSchema.table("plans", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  version: integer("version").notNull().default(1),
  state: text("state").notNull().default("active"), // active | retired
  offeredInMilestone: jsonb("offered_in_milestone").notNull().$type<string[]>().default([]),
  limits: jsonb("limits").notNull(),
  moduleEntitlements: jsonb("module_entitlements").notNull().$type<string[]>().default([]),
  price: jsonb("price").notNull(),
  licenceShape: text("licence_shape").notNull(), // perpetual | renewable_30d
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
