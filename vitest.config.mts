import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
    resolve: {
        alias: {
            "@": path.resolve(root),
        },
    },
    test: {
        environment: "node",
        include: ["tests/unit/**/*.test.ts"],
        clearMocks: true,
        restoreMocks: true,
        coverage: {
            provider: "v8",
            include: ["lib/**/*.ts", "server/**/*.ts", "app/api/**/*.ts"],
            reporter: ["text", "html"],
        },
    },
});
