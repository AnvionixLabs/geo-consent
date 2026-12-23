import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    include: ["test/**/*.test.{ts,tsx,mjs}"],
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      // text: the terminal; html: the browsable report; lcov and json-summary: scripts/check-pr-tests.mjs.
      reporter: ["text", "html", "lcov", "json-summary"],
      reportsDirectory: "coverage",
      // The floor for the whole package. Raise it when coverage goes up; never lower it to get a change in.
      thresholds: { statements: 94, branches: 90, functions: 93, lines: 96 },
    },
  },
})
