
import { describe, expect, it, afterAll } from "vitest";
import { createApp } from "../src/app.js";
import { pool } from "../src/db/index.js";

const app = createApp();
const uniq = () => `test-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
const testPassword = "CorrectHorseBatteryStaple123!";

describe("Auth Package (P2.2) - Integration Tests", () => {
  afterAll(async () => {
    await pool.end(); // CRITICAL: prevents Vitest from hanging
  });

  it("should create account and return mfa_enrolled false", async () => {
    const email = uniq();
    const res = await app.request("/v1/accounts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: testPassword }),
    });
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.email).toBe(email);
    expect(data.mfa_enrolled).toBe(false);
  }, 30000);

  it("should refuse login when mfa_enrolled is false", async () => {
    const email = uniq();
    await app.request("/v1/accounts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: testPassword }),
    });
    
    const res = await app.request("/v1/accounts/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: testPassword }),
    });
    expect(res.status).toBe(401);
    expect((await res.json()).detail).toContain("MFA not enrolled");
  }, 30000);

  it("should reject incorrect password", async () => {
    const email = uniq();
    await app.request("/v1/accounts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: testPassword }),
    });
    
    const res = await app.request("/v1/accounts/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: "wrongpassword" }),
    });
    expect(res.status).toBe(401);
  }, 30000);

  it("should enforce unique email constraint", async () => {
    const email = uniq();
    await app.request("/v1/accounts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: testPassword }),
    });

    const res = await app.request("/v1/accounts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: testPassword }),
    });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("ConflictError");
  }, 30000);
});

