import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    reconcileStripe: vi.fn(),
    scheduleOutbox: vi.fn(),
}));

vi.mock("@/lib/reconciliation/service", () => ({
    reconcileStripe: mocks.reconcileStripe,
}));

vi.mock("@/lib/email/outbox", () => ({
    scheduleOutboxProcessing: mocks.scheduleOutbox,
}));

import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/jobs/reconcile/route";

const secret = "reconcile-secret";

function makeRequest(headers: Record<string, string> = {}) {
    return new NextRequest("http://localhost:3000/api/jobs/reconcile", { headers });
}

describe("/api/jobs/reconcile", () => {
    const originalSecret = process.env.RECONCILIATION_SECRET;

    beforeEach(() => {
        vi.clearAllMocks();
        process.env.RECONCILIATION_SECRET = secret;
        mocks.reconcileStripe.mockResolvedValue({
            checkout: { scanned: 2, fulfilled: 1, skipped: 1, failed: 0 },
            refunds: { checked: 1, updated: 0, failed: 0 },
        });
    });

    afterEach(() => {
        if (originalSecret === undefined) delete process.env.RECONCILIATION_SECRET;
        else process.env.RECONCILIATION_SECRET = originalSecret;
    });

    it("is disabled when the secret is not configured", async () => {
        delete process.env.RECONCILIATION_SECRET;

        const res = await GET(makeRequest());

        expect(res.status).toBe(401);
        expect(mocks.reconcileStripe).not.toHaveBeenCalled();
    });

    it("rejects a wrong bearer token", async () => {
        const res = await POST(makeRequest({ authorization: "Bearer wrong" }));

        expect(res.status).toBe(401);
        expect(mocks.reconcileStripe).not.toHaveBeenCalled();
    });

    it("runs reconciliation and schedules the outbox when work was done", async () => {
        const res = await POST(makeRequest({ authorization: `Bearer ${secret}` }));

        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toEqual({
            checkout: { scanned: 2, fulfilled: 1, skipped: 1, failed: 0 },
            refunds: { checked: 1, updated: 0, failed: 0 },
        });
        expect(mocks.scheduleOutbox).toHaveBeenCalledOnce();
    });

    it("skips outbox scheduling when nothing changed", async () => {
        mocks.reconcileStripe.mockResolvedValue({
            checkout: { scanned: 1, fulfilled: 0, skipped: 1, failed: 0 },
            refunds: { checked: 1, updated: 0, failed: 0 },
        });

        await GET(makeRequest({ authorization: `Bearer ${secret}` }));

        expect(mocks.scheduleOutbox).not.toHaveBeenCalled();
    });

    it("returns 500 when reconciliation throws", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.reconcileStripe.mockRejectedValue(new Error("stripe down"));

        const res = await GET(makeRequest({ authorization: `Bearer ${secret}` }));

        expect(res.status).toBe(500);
        expect(consoleError).toHaveBeenCalled();
    });
});
