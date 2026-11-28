import { Hono } from "hono";
import { pool } from "./db/index.js";
import { authRouter } from "./packages/auth/index.js";
import { projectsRouter } from "./packages/projects/index.js";
import { billingRouter, seedPlansIfEmpty } from "./packages/billing/index.js";
import { backupsRouter } from "./packages/backups/index.js";
import { modulesRouter } from "./packages/modules/index.js";
import { recoveryRouter } from "./packages/recovery/index.js";
import { startBackgroundWorker } from "./packages/jobs/worker.js";

export async function createApp() {
  await seedPlansIfEmpty();
  startBackgroundWorker();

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

  app.route("/v1", authRouter);
  app.route("/v1", projectsRouter);
  app.route("/v1", billingRouter);
  app.route("/v1", backupsRouter);
  app.route("/v1", modulesRouter);
  app.route("/v1", recoveryRouter);

  app.all("/ops/*", (c) => c.json({ error: "not_found" }, 404));

  return app;
}

