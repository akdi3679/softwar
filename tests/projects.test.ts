
import { describe, expect, it, afterAll } from "vitest";
import { db, pool } from "../src/db/index.js";
import { projects, projectDevices } from "../src/packages/projects/schema.js";
import { eq } from "drizzle-orm";
import { randomUUID } from "crypto";

const testEmail = `test-${Date.now()}@example.com`;

describe("Projects Package (P2.3) - Unit Tests", () => {
  let testProjectId: string;

  afterAll(async () => {
    if (testProjectId) {
      await db.delete(projectDevices).where(eq(projectDevices.projectId, testProjectId));
      await db.delete(projects).where(eq(projects.projectId, testProjectId));
    }
    await pool.end(); // CRITICAL: prevents Vitest from hanging
  });

  it("should create project with valid escrow public key", async () => {
    testProjectId = randomUUID();
    const escrowPublicKey = "a".repeat(64);

    await db.insert(projects).values({
      projectId: testProjectId,
      name: "Test Lab",
      businessType: "food_lab",
      adminContact: testEmail,
      escrowPublicKey,
      licenseState: "trial",
    });

    const [project] = await db.select().from(projects).where(eq(projects.projectId, testProjectId)).limit(1);
    expect(project).toBeDefined();
    expect(project.name).toBe("Test Lab");
    expect(project.escrowPublicKey).toBe(escrowPublicKey);
  }, 15000);

  it("should register device for a project", async () => {
    const deviceId = randomUUID();
    await db.insert(projectDevices).values({
      id: randomUUID(),
      projectId: testProjectId,
      deviceId,
    });

    const [device] = await db.select().from(projectDevices).where(eq(projectDevices.projectId, testProjectId)).limit(1);
    expect(device).toBeDefined();
    expect(device.deviceId).toBe(deviceId);
  }, 15000);

  it("should prevent duplicate device registration (same deviceId)", async () => {
    const deviceId = randomUUID();
    await db.insert(projectDevices).values({
      id: randomUUID(),
      projectId: testProjectId,
      deviceId,
    });

    await expect(
      db.insert(projectDevices).values({
        id: randomUUID(),
        projectId: testProjectId,
        deviceId,
      })
    ).rejects.toThrow();
  }, 15000);
});
