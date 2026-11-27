import "dotenv/config";
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: ["./src/packages/*/schema.ts", "./src/audit/schema.ts", "./src/kms/schema.ts"],
  out: "./drizzle",
  schemaFilter: ["auth", "projects", "modules", "billing", "backups", "discovery", "kms", "audit", "public", "billing"],
  dbCredentials: { url: process.env.DATABASE_URL! },
  strict: true,
  verbose: true,
});

