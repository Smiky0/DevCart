import { defineConfig } from "vitest/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
    test: {
        environment: "node",
        globals: false,
        clearMocks: true,
        restoreMocks: true,
        include: ["tests/integration/**/*.test.ts"],
        fileParallelism: false,
        testTimeout: 60_000,
        hookTimeout: 180_000,
    },
    resolve: {
        alias: {
            "@": path.resolve(root),
        },
    },
});
