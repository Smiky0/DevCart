import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getEnabledAuthProviders } from "@/lib/authProviders";

const originalEnv = {
    githubId: process.env.AUTH_GITHUB_ID,
    githubSecret: process.env.AUTH_GITHUB_SECRET,
    googleId: process.env.AUTH_GOOGLE_ID,
    googleSecret: process.env.AUTH_GOOGLE_SECRET,
};

function restore(key: keyof typeof originalEnv) {
    const value = originalEnv[key];
    const envKey = {
        githubId: "AUTH_GITHUB_ID",
        githubSecret: "AUTH_GITHUB_SECRET",
        googleId: "AUTH_GOOGLE_ID",
        googleSecret: "AUTH_GOOGLE_SECRET",
    }[key];

    if (value === undefined) delete process.env[envKey];
    else process.env[envKey] = value;
}

describe("getEnabledAuthProviders", () => {
    beforeEach(() => {
        delete process.env.AUTH_GITHUB_ID;
        delete process.env.AUTH_GITHUB_SECRET;
        delete process.env.AUTH_GOOGLE_ID;
        delete process.env.AUTH_GOOGLE_SECRET;
    });

    afterEach(() => {
        restore("githubId");
        restore("githubSecret");
        restore("googleId");
        restore("googleSecret");
    });

    it("returns no providers when credentials are absent", () => {
        expect(getEnabledAuthProviders()).toEqual([]);
    });

    it("requires both halves of a provider's credentials", () => {
        process.env.AUTH_GITHUB_ID = "gh-id";
        process.env.AUTH_GOOGLE_ID = "google-id";

        expect(getEnabledAuthProviders()).toEqual([]);
    });

    it("returns only the providers that are fully configured", () => {
        process.env.AUTH_GITHUB_ID = "gh-id";
        process.env.AUTH_GITHUB_SECRET = "gh-secret";
        process.env.AUTH_GOOGLE_ID = "google-id";

        expect(getEnabledAuthProviders()).toEqual([{ id: "github", label: "GitHub" }]);
    });

    it("returns providers in stable GitHub then Google order", () => {
        process.env.AUTH_GOOGLE_ID = "google-id";
        process.env.AUTH_GOOGLE_SECRET = "google-secret";
        process.env.AUTH_GITHUB_ID = "gh-id";
        process.env.AUTH_GITHUB_SECRET = "gh-secret";

        expect(getEnabledAuthProviders()).toEqual([
            { id: "github", label: "GitHub" },
            { id: "google", label: "Google" },
        ]);
    });
});
