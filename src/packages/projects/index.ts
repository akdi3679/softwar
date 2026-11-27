import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "../../db/index.js";
import { devices } from "./schema.js";

export const projectsRouter = new Hono();

projectsRouter.post("/devices", async (c) => {
  const accountId = c.get("accountId");
  if (!accountId) return c.json({ error: "AuthorizationError" }, 401);
  
  const body = await c.req.json().catch(() => null);
  const parsed = z.object({
    publicKey: z.string().min(1),
  }).safeParse(body);
  
  if (!parsed.success) {
    return c.json({ error: "ValidationError", detail: parsed.error.issues }, 400);
  }
  
  const deviceId = randomUUID();
  await db.insert(devices).values({ id: deviceId, accountId, publicKey: parsed.data.publicKey });
  
  return c.json({ deviceId }, 201);
});