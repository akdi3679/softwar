// src/index.ts
import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { env } from "./env.js";

async function main() {
  const app = await createApp();
  serve({ fetch: app.fetch, port: env.PORT });
  console.log(`platform-cloud listening on http://localhost:${env.PORT}`);
}

main().catch(console.error);
