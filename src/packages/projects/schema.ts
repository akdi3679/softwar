import { pgSchema } from "drizzle-orm/pg-core";
/** ADR-002 / ADR-022. Tables land in P2.3 (projects + escrow public key). */
export const projectsSchema = pgSchema("projects");