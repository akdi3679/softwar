import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import { plans } from "./schema.js";
import { PLAN_SEED } from "./seed.js";

export const billingRouter = new Hono();

/**
 * GET /v1/plans
 * Returns all active plans. The app filters by `offered_in_milestone` client-side.
 * ADR-021: plans are data, not code branches.
 */
billingRouter.get("/plans", async (c) => {
  const rows = await db.select().from(plans).where(eq(plans.state, "active"));
  return c.json(rows);
});

/**
 * Seed the plans table if empty.
 * Called once at startup or manually. Idempotent.
 */
export async function seedPlansIfEmpty(): Promise<void> {
  const existing = await db.select({ id: plans.id }).from(plans).limit(1);
  if (existing.length > 0) return;

  for (const plan of PLAN_SEED) {
    await db.insert(plans).values(plan);
  }
}
