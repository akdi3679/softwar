import { pgSchema } from "drizzle-orm/pg-core";
/** ADR-005 / ADR-022. Ciphertext + wrapped Backup Key metadata, P2.6. */
export const backupsSchema = pgSchema("backups");