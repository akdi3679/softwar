import "dotenv/config";
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: ["./src/packages/*/schema.ts","./src/packages/ops/schema.ts" ,  "./src/audit/schema.ts", "./src/kms/schema.ts", "./src/packages/backups/schema.ts", "./src/packages/modules/schema.ts", "./src/packages/recovery/schema.ts", "./src/packages/jobs/schema.ts"],
  out: "./drizzle",
  schemaFilter: ["auth", "ops" ,"projects", "modules", "billing", "backups", "discovery", "kms", "audit", "public", "billing", "backups", "modules", "recovery", "jobs"],
  dbCredentials: { url: process.env.DATABASE_URL! },
  strict: true,
  verbose: true,
});





