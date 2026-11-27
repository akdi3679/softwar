import { z } from "zod";
import "dotenv/config";

export const envSchema = z.object({
  PORT: z.coerce.number().default(8787),
  DATABASE_URL: z.string().url(),
  CLOUD_MASTER_KEY: z.string().regex(/^[0-9a-f]{64}$/, "CLOUD_MASTER_KEY must be 32 bytes of hex"),
});

export const env = envSchema.parse(process.env);
