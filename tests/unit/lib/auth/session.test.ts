import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    getSession: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
    auth: { api: { getSession: mocks.getSession } },
}));

vi.mock("next/headers", () => ({
    headers: vi.fn(async () => new Headers()),
}));

import { getRegisteredUser, getSessionUser } from "@/lib/auth/session";

describe("auth session helpers", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("returns null when there is no session", async () => {
        mocks.getSession.mockResolvedValue(null);

        await expect(getSessionUser()).resolves.toBeNull();
        await expect(getRegisteredUser()).resolves.toBeNull();
    });

    it("rejects banned sessions", async () => {
        mocks.getSession.mockResolvedValue({
            user: { id: "user-1", isAnonymous: false, banned: true },
        });

        await expect(getSessionUser()).resolves.toBeNull();
        await expect(getRegisteredUser()).resolves.toBeNull();
    });

    it("allows anonymous guests but not as registered users", async () => {
        const user = { id: "guest-1", isAnonymous: true, banned: false };
        mocks.getSession.mockResolvedValue({ user });

        await expect(getSessionUser()).resolves.toBe(user);
        await expect(getRegisteredUser()).resolves.toBeNull();
    });

    it("returns registered users", async () => {
        const user = { id: "user-1", isAnonymous: false, banned: false };
        mocks.getSession.mockResolvedValue({ user });

        await expect(getSessionUser()).resolves.toBe(user);
        await expect(getRegisteredUser()).resolves.toBe(user);
    });
});
