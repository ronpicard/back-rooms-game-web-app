import { defineConfig } from "vitest/config";

/** GitHub Pages project sites live under /<repo>/; CI sets BASE_PATH. Local dev uses "/". */
const base = process.env.BASE_PATH ?? "/";

export default defineConfig({
  base,
  server: {
    port: 5173,
    open: true,
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
