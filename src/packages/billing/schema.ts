import { pgSchema } from "drizzle-orm/pg-core";
/** ADR-021. Plans-as-data lands in P2.4. */
export const billingSchema = pgSchema("billing");