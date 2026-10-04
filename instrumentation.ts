import * as Sentry from "@sentry/nextjs";
import { assertEnv } from "./lib/env";

export async function register() {
    if (process.env.NEXT_RUNTIME === "nodejs") {
        // Fail fast on a misconfigured deploy: one clear error naming every
        // missing variable, instead of a mid-request crash in whichever route
        // happens to read it first.
        assertEnv();
        await import("./sentry.server.config");
    }

    if (process.env.NEXT_RUNTIME === "edge") {
        await import("./sentry.edge.config");
    }
}

export const onRequestError = Sentry.captureRequestError;
