import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { eq, and } from "drizzle-orm";
import { db } from "../../db/index.js";
import { requireAccount } from "../auth/index.js";
import { generateEscrowKeypair } from "../../kms/index.js";
import { projects } from "./schema.js";

export const projectsRouter = new Hono();

const CreateProject = z.object({
  name: z.string().min(1).max(200),
  business_type: z.enum(["food_lab", "medical_reception", "other"]),
  admin_contact: z.string().email(),
});

projectsRouter.post("/projects", requireAccount, async (c) => {
  const accountId = c.get("accountId") as string;
  const parsed = CreateProject.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) {
    return c.json({ error: "ValidationError", detail: parsed.error.issues }, 400);
  }

  const projectId = randomUUID();
  const escrow = await generateEscrowKeypair();

  await db.insert(projects).values({
    projectId,
    accountId,
    name: parsed.data.name,
    businessType: parsed.data.business_type,
    adminContact: parsed.data.admin_contact,
    escrowKeyId: escrow.keyId,
    escrowAlgorithm: escrow.algorithm,
    escrowPublicKey: escrow.publicKeyHex,
    custodyMode: "assisted",
  });

  return c.json(
    {
      project_id: projectId,
      escrow_public_key: escrow.publicKeyHex,
      escrow_algorithm: escrow.algorithm,
      custody_mode: "assisted",
    },
    201,
  );
});

projectsRouter.get("/projects", requireAccount, async (c) => {
  const accountId = c.get("accountId") as string;
  const rows = await db.select().from(projects).where(eq(projects.accountId, accountId));
  return c.json(
    rows.map((p) => ({
      project_id: p.projectId,
      name: p.name,
      business_type: p.businessType,
      state: p.licenseState,
    })),
  );
});

projectsRouter.get("/projects/:id/escrow-public-key", requireAccount, async (c) => {
  const accountId = c.get("accountId") as string;
  const [p] = await db
    .select()
    .from(projects)
    .where(eq(projects.projectId, c.req.param("id")))
    .limit(1);

  if (!p || p.accountId !== accountId) {
    return c.json({ error: "NotFoundError" }, 404);
  }

  return c.json({
    escrow_public_key: p.escrowPublicKey,
    escrow_algorithm: p.escrowAlgorithm,
    custody_mode: p.custodyMode,
  });
});

// Public API for other packages (ADR-001 lock 8)
export async function findOwnedProject(accountId: string, projectId: string) {
  const [p] = await db.select().from(projects)
    .where(and(eq(projects.projectId, projectId), eq(projects.accountId, accountId)))
    .limit(1);
  return p;
}

