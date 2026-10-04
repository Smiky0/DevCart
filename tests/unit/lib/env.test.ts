import { describe, expect, it } from "vitest";
import { assertEnv, requiredEnv } from "@/lib/env";

describe("lib/env", () => {
    describe("requiredEnv", () => {
        it("returns the value when set", () => {
            process.env.DEVCART_TEST_VAR = "hello";
            expect(requiredEnv("DEVCART_TEST_VAR")).toBe("hello");
            delete process.env.DEVCART_TEST_VAR;
        });

        it("throws when the variable is missing", () => {
            delete process.env.DEVCART_TEST_VAR;
            expect(() => requiredEnv("DEVCART_TEST_VAR")).toThrow(
                "Missing required environment variable: DEVCART_TEST_VAR",
            );
        });

        it("throws when the variable is blank", () => {
            process.env.DEVCART_TEST_VAR = "   ";
            expect(() => requiredEnv("DEVCART_TEST_VAR")).toThrow();
            delete process.env.DEVCART_TEST_VAR;
        });
    });

    describe("assertEnv", () => {
        it("throws when a required variable is missing", () => {
            delete process.env.DATABASE_URL;
            expect(() => assertEnv()).toThrow("Missing required environment variable");
        });
    });
});
