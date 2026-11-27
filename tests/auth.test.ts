
import { describe, expect, it, afterAll } from "vitest";
import { createApp } from "../src/app.js";
import { pool } from "../src/db/index.js";

const app = createApp();
const uniq = () => `test-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
const testPassword = "CorrectHorseBatteryStaple123!";

describe("Auth Package (P2.2) - Integration Tests", () => {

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
  it("should register a device with both public keys", async () => {
    const email = uniq();
    await app.request("/v1/accounts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: testPassword }),
    });
    
    // Enroll MFA to get a valid session
    const created = await app.request("/v1/accounts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: uniq(), password: testPassword }),
    }).then(r => r.json());
    
    await app.request("/v1/accounts/mfa/enroll", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ account_id: created.account_id }),
    });
    
    const session = await app.request("/v1/accounts/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: created.email, password: testPassword }),
    }).then(r => r.json());

    const headers = { 
      "content-type": "application/json", 
      "authorization": `Bearer ${session.token}` 
    };

    const res = await app.request("/v1/devices/register", {
      method: "POST",
      headers,
      body: JSON.stringify({ 
        signing_pubkey: "ed25519_pubkey_here", 
        encryption_pubkey: "x25519_pubkey_here" 
      }),
    });

    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.device_id).toBeDefined();
  }, 30000);

