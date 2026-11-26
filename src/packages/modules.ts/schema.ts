import { pgSchema } from "drizzle-orm/pg-core";
/** ADR-007 / ADR-013. Catalog + versions land in P2.4. */
export const modulesSchema = pgSchema("modules");