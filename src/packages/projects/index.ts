import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import { appendAudit, nowZ } from "../../audit/chain.js";
import { keyCustody } from "../../kms/index.js";
import { requireAccount } from "../auth/index.js";
import { projects } from "./schema.js";

export const projectsRouter = new Hono();

const CreateProject = z.object({
  name: z.string().min(1).max(200),
  business_type: z.enum(["food_lab", "medical_reception", "other"]),
  admin_last_name: z.string().min(1).max(200),
});

projectsRouter.post("/projects", requireAccount, async (c) => {
  const accountId = c.get("accountId") as string;
  const parsed = CreateProject.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "ValidationError", detail: parsed.error.issues }, 400);
  }
  const projectId = randomUUID();
  const escrow = await keyCustody.generateEscrowKeypair();
  const now = nowZ();

  await db.transaction(async (tx) => {
    await tx.insert(projects).values({
      projectId,
      accountId,
      name: parsed.data.name,
      businessType: parsed.data.business_type,
      adminLastName: parsed.data.admin_last_name,
      escrowKeyId: escrow.keyId,
      escrowAlgorithm: escrow.algorithm,
      escrowPublicKey: escrow.publicKeyHex,
    });
    await appendAudit(tx, {
      event_sequence: null,
      entity_type: "project",
      entity_id: projectId,
      action: "create",
      actor_id: `account:${accountId}`,
      payload: { business_type: parsed.data.business_type, escrow_algorithm: escrow.algorithm },
      created_at: now,
    });
  });

  // ADR-022 §2 step 5: only the PUBLIC half leaves the Cloud.
  return c.json(
    { project_id: projectId, escrow_public_key: escrow.publicKeyHex, escrow_algorithm: escrow.algorithm, custody_mode: "assisted" },
    201,
  );
});

projectsRouter.get("/projects", requireAccount, async (c) => {
  const accountId = c.get("accountId") as string;
  const rows = await db.select().from(projects).where(eq(projects.accountId, accountId));
  return c.json(rows.map((p) => ({ project_id: p.projectId, name: p.name, business_type: p.businessType, state: p.state })));
});

projectsRouter.get("/projects/:id/escrow-public-key", requireAccount, async (c) => {
  const accountId = c.get("accountId") as string;
  const [p] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.projectId, c.req.param("id")), eq(projects.accountId, accountId)))
    .limit(1);
  if (!p) return c.json({ error: "NotFoundError" }, 404);
  return c.json({ escrow_public_key: p.escrowPublicKey, escrow_algorithm: p.escrowAlgorithm, custody_mode: p.custodyMode });
});