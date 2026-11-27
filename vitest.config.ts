import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    testTimeout: 60000, // 60s for Argon2id 64MB hashing
    hookTimeout: 60000,
    globalTeardown: ["./tests/teardown.ts"],
  },
});
