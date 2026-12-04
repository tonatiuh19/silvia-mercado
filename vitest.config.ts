import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

const alias = {
  "@": path.resolve(import.meta.dirname, "client"),
  "@shared": path.resolve(import.meta.dirname, "shared"),
};

/**
 * Two projects, same as groundwork:
 *  - node:  api unit tests + API route tests on the in-memory repo (fast, no network).
 *           *.integration.test.ts hit the shared TiDB and only run with DB_TESTS=1 (`npm run test:db`).
 *  - jsdom: client component specs with a mocked axios layer.
 */
const runDb = process.env.DB_TESTS === "1";

export default defineConfig({
  plugins: [react()],
  resolve: { alias },
  test: {
    // Never inherit the "Próximamente" lock from a developer's .env (dotenv won't override these).
          env: { VITEST: "true", COMING_SOON: "", COMING_SOON_PASSWORD: "", COMING_SOON_SECRET: "" },
    projects: [
      {
        plugins: [react()],
        resolve: { alias },
        test: {
          name: "node",
          include: runDb ? ["api/**/*.test.ts", "client/**/*.spec.ts"] : ["api/**/*.test.ts", "client/**/*.spec.ts"],
          exclude: runDb ? ["node_modules/**"] : ["node_modules/**", "api/**/*.integration.test.ts"],
          globalSetup: runDb ? ["api/testGlobalSetup.ts"] : [],
          environment: "node",
          // Never inherit the "Próximamente" lock from a developer's .env (dotenv won't override these).
          env: { VITEST: "true", COMING_SOON: "", COMING_SOON_PASSWORD: "", COMING_SOON_SECRET: "" },
          testTimeout: runDb ? 120_000 : 15_000,
          hookTimeout: runDb ? 90_000 : 15_000,
          maxWorkers: 4,
          sequence: { groupOrder: 0 },
        },
      },
      {
        plugins: [react()],
        resolve: { alias },
        test: {
          name: "jsdom",
          include: ["client/**/*.spec.tsx"],
          environment: "jsdom",
          setupFiles: ["client/test/setup.ts"],
          // Never inherit the "Próximamente" lock from a developer's .env (dotenv won't override these).
          env: { VITEST: "true", COMING_SOON: "", COMING_SOON_PASSWORD: "", COMING_SOON_SECRET: "" },
          sequence: { groupOrder: 1 },
        },
      },
    ],
  },
});
