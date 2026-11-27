import { describe, expect, it, afterAll } from "vitest";
import { createApp } from "../src/app.js";
import { db, pool } from "../src/db/index.js";
import { projects } from "../src/packages/projects/schema.js";
import { kmsKeys } from "../src/kms/schema.js";
import { eq } from "drizzle-orm";

const app = createApp();
const PW = "correct-horse-battery";

async function authedAccount() {
  const email = `t-${crypto.randomUUID()}@lab.test`;
  const created = await app.request("/v1/accounts", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PW }),
  }).then((r) => r.json());
  await app.request("/v1/accounts/mfa/enroll", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ account_id: created.account_id }),
  });
  const s = await app.request("/v1/accounts/sessions", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PW }),
  }).then((r) => r.json());
  return { accountId: created.account_id, headers: { "content-type": "application/json", authorization: `Bearer ${s.token}` } };
}

const body = { name: "Lab One", business_type: "food_lab", admin_last_name: "Smith" };

afterAll(async () => { await pool.end(); });

describe("projects + escrow (ADR-022 Â§2)", () => {
  it("returns a 32-byte X25519 escrow PUBLIC key at registration", async () => {
    const a = await authedAccount();
    const res = await app.request("/v1/projects", { method: "POST", headers: a.headers, body: JSON.stringify(body) });
    expect(res.status).toBe(201);
    const j = await res.json();
    expect(j.escrow_algorithm).toBe("x25519");
    expect(j.escrow_public_key).toMatch(/^[0-9a-f]{64}$/);
    expect(j.custody_mode).toBe("assisted");
    expect(JSON.stringify(j)).not.toContain("private");
  }, 40000);

  it("never stores escrow private material in the projects table", async () => {
    const a = await authedAccount();
    const j = await app.request("/v1/projects", { method: "POST", headers: a.headers, body: JSON.stringify(body) }).then(r => r.json());
    const [p] = await db.select().from(projects).where(eq(projects.projectId, j.project_id));
    expect(Object.keys(p)).not.toContain("escrowPrivateKeyEncrypted");
    const [k] = await db.select().from(kmsKeys).where(eq(kmsKeys.keyId, p.escrowKeyId));
    expect(k.wrappedPrivateKey).not.toContain(p.escrowPublicKey);
    expect(Buffer.from(k.wrappedPrivateKey, "base64").length).toBeGreaterThan(32);
  }, 40000);

  it("escrow-public-key GET returns the same key", async () => {
    const a = await authedAccount();
    const j = await app.request("/v1/projects", { method: "POST", headers: a.headers, body: JSON.stringify(body) }).then(r => r.json());
    const k = await app.request(`/v1/projects/${j.project_id}/escrow-public-key`, { headers: a.headers }).then(r => r.json());
    expect(k.escrow_public_key).toBe(j.escrow_public_key);
  }, 40000);

  it("lists only the caller's projects", async () => {
    const a = await authedAccount();
    const b = await authedAccount();
    await app.request("/v1/projects", { method: "POST", headers: a.headers, body: JSON.stringify(body) });
    const list = await app.request("/v1/projects", { headers: b.headers }).then(r => r.json());
    expect(list).toHaveLength(0);
  }, 40000);

  it("refuses every project endpoint without a session", async () => {
    for (const [m, p] of [["POST", "/v1/projects"], ["GET", "/v1/projects"], ["GET", "/v1/projects/x/escrow-public-key"]]) {
      const res = await app.request(p, { method: m, headers: { "content-type": "application/json" }, body: m === "POST" ? JSON.stringify(body) : undefined });
      expect(res.status).toBe(401);
    }
  }, 20000);
});
