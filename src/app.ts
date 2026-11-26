// src/app.ts
import { Hono } from "hono";
import { pool } from "./db/index.js";

export function createApp() {
  const app = new Hono();

  app.get("/health", (c) => c.json({ ok: true, service: "platform-cloud" }));

  app.get("/health/deep", async (c) => {
    try {
      const r = await pool.query("SELECT 1 AS up");
      return c.json({ ok: r.rows[0]?.up === 1, db: "up" });
    } catch (e) {
      return c.json({ ok: false, db: "down", error: String(e) }, 503);
    }
  });

  // ADR-013: the public listener never routes /ops/*.
  app.all("/ops/*", (c) => c.json({ error: "not_found" }, 404));

  return app;
}