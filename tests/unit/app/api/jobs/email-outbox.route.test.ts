import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    processEmailOutbox: vi.fn(),
}));

vi.mock("@/lib/email/outbox", () => ({
    processEmailOutbox: mocks.processEmailOutbox,
}));

import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/jobs/email-outbox/route";

const secret = "outbox-secret";

function makeRequest(headers: Record<string, string> = {}) {
    return new NextRequest("http://localhost:3000/api/jobs/email-outbox", {
        headers,
    });
}

describe("/api/jobs/email-outbox", () => {
    const originalSecret = process.env.OUTBOX_SECRET;

    beforeEach(() => {
        vi.clearAllMocks();
        process.env.OUTBOX_SECRET = secret;
        mocks.processEmailOutbox.mockResolvedValue({ sent: 2, failed: 0 });
    });

    afterEach(() => {
        if (originalSecret === undefined) delete process.env.OUTBOX_SECRET;
        else process.env.OUTBOX_SECRET = originalSecret;
    });

    it("is disabled when the secret is not configured", async () => {
        delete process.env.OUTBOX_SECRET;

        const res = await GET(makeRequest());

        expect(res.status).toBe(401);
        expect(mocks.processEmailOutbox).not.toHaveBeenCalled();
    });

    it("rejects a wrong bearer token", async () => {
        const res = await POST(makeRequest({ authorization: "Bearer wrong" }));

        expect(res.status).toBe(401);
        expect(mocks.processEmailOutbox).not.toHaveBeenCalled();
    });

    it("processes the outbox with a valid bearer token", async () => {
        const res = await POST(makeRequest({ authorization: `Bearer ${secret}` }));

        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toEqual({ sent: 2, failed: 0 });
        expect(mocks.processEmailOutbox).toHaveBeenCalledOnce();
    });

    it("returns 500 when processing throws", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.processEmailOutbox.mockRejectedValue(new Error("resend down"));

        const res = await GET(makeRequest({ authorization: `Bearer ${secret}` }));

        expect(res.status).toBe(500);
        await expect(res.json()).resolves.toEqual({
            error: "Email outbox processing failed",
        });
        expect(consoleError).toHaveBeenCalled();
    });
});
