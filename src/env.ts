import "dotenv/config";
import { z } from "zod";

const Schema = z.object({
  PORT: z.coerce.number().int().positive().default(8787),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().startsWith("postgres", "DATABASE_URL must be a postgres:// URL"),
  CLOUD_MASTER_KEY: z.string().regex(/^[0-9a-f]{64}$/, "CLOUD_MASTER_KEY must be 64 hex chars"),
});

export const env = Schema.parse(process.env);