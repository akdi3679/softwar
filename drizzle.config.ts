import "dotenv/config";
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/packages/*/schema.ts",
  out: "./drizzle",
  schemaFilter: ["auth", "projects", "modules", "billing", "backups", "discovery"],
  dbCredentials: { url: process.env.DATABASE_URL! },
  strict: true,
  verbose: true,
});