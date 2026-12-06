import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

// `vitest run --mode upstream` runs only the live checks against the real data sources.
export default defineConfig(({ mode }) => ({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test:
    mode === "upstream"
      ? { include: ["src/**/*.live.test.ts"] }
      : { include: ["src/**/*.test.ts"], exclude: [...configDefaults.exclude, "src/**/*.live.test.ts"] },
}));
