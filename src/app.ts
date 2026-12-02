import { Hono } from "hono";
import { cors } from "hono/cors";
import { pool } from "./db/index.js";
import { authRouter } from "./packages/auth/index.js";
import { projectsRouter } from "./packages/projects/index.js";
import { billingRouter, seedPlansIfEmpty } from "./packages/billing/index.js";
import { backupsRouter } from "./packages/backups/index.js";
import { modulesRouter } from "./packages/modules/index.js";
import { recoveryRouter } from "./packages/recovery/index.js";
import { opsRouter, seedStaffIfEmpty } from "./packages/ops/index.js";
import { startBackgroundWorker } from "./packages/jobs/worker.js";

export async function createApp() {
  await seedPlansIfEmpty();
  await seedStaffIfEmpty();
  startBackgroundWorker();

  const app = new Hono();

  const allowedOrigins = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    process.env.FRONTEND_URL || "https://platform-frontend.onrender.com"
  ];

  const corsOrigin = (origin: string) => {
    if (allowedOrigins.includes(origin) || origin.endsWith('.onrender.com')) {
      return origin;
    }
    return allowedOrigins[0];
  };

    // 🔍 DIAGNOSTIC: trace chaque requête /ops (cookies reçus, payload token, statut)
  app.use("/ops/*", async (c, next) => {
    const cookieHeader = c.req.header("cookie") ?? "";
    const names = cookieHeader.split(";").map((s) => s.trim().split("=")[0]).filter(Boolean);
    const m = /(?:^|;\s*)token=([^;]*)/.exec(cookieHeader);
    let payload = "none";
    if (m) {
      try { payload = Buffer.from(m[1].split(".")[1], "base64url").toString("utf8"); } catch { payload = "undecodable"; }
    }
    await next();
    console.log(`[OPS] ${c.req.method} ${new URL(c.req.url).pathname} -> ${c.res.status} | cookies=[${names.join(",")}] | token=${payload}`);
  });
app.use("/ops/*", cors({
    origin: corsOrigin,
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "X-CSRF-Token"],
    exposeHeaders: ["Content-Length", "Set-Cookie"],
    maxAge: 600,
    credentials: true,
  }));

  app.use("/v1/*", cors({
    origin: corsOrigin,
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "X-CSRF-Token"],
    exposeHeaders: ["Content-Length", "Set-Cookie"],
    maxAge: 600,
    credentials: true,
  }));

  app.get("/health", (c) => c.json({ ok: true, service: "platform-cloud" }));

  app.get("/health/deep", async (c) => {
    try {
      const r = await pool.query("SELECT 1 AS up");
      return c.json({ ok: r.rows[0]?.up === 1, db: "up" });
    } catch (e) {
      console.error("[health/deep]", e);
      return c.json({ ok: false, db: "down" }, 503);
    }
  });

  app.route("/v1", authRouter);
  app.route("/v1", projectsRouter);
  app.route("/v1", billingRouter);
  app.route("/v1", backupsRouter);
  app.route("/v1", modulesRouter);
  app.route("/v1", recoveryRouter);
  app.route("/ops", opsRouter);

  return app;
}
