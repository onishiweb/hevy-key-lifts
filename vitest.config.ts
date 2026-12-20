import { defineConfig } from "vitest/config";

// Separate from vite.config.ts so the React Router and Netlify plugins
// don't load during unit tests.
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    include: ["app/**/*.test.ts"],
    coverage: {
      include: ["app/domain/**", "app/disciplines/**"],
      thresholds: { lines: 90, functions: 90, branches: 90, statements: 90 },
    },
  },
});
