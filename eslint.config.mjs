import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
    ...nextVitals,
    ...nextTs,
    // Override default ignores of eslint-config-next.
    globalIgnores([
        // Default ignores of eslint-config-next:
        ".next/**",
        "out/**",
        "build/**",
        "next-env.d.ts",
        // Test tooling output:
        "coverage/**",
        // Local-only k6 harnesses (gitignored). These use k6's
        // `export default function () {}` idiom and `_` discard params,
        // which do not match the app's lint rules.
        "load/**",
    ]),
]);

export default eslintConfig;
