import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    queryRaw: vi.fn(),
    update: vi.fn(),
    send: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    default: {
        $queryRaw: mocks.queryRaw,
        emailOutbox: { update: mocks.update },
    },
}));

vi.mock("resend", () => ({
    Resend: class {
        emails = { send: mocks.send };
    },
}));

import { processEmailOutbox } from "@/lib/email/outbox";

function makeEmail(overrides: Record<string, unknown> = {}) {
    return {
        id: "email-1",
        recipient: "buyer@example.com",
        subject: "Receipt",
        html: "<p>Receipt</p>",
        text: "Receipt",
        attempts: 0,
        ...overrides,
    };
}

describe("processEmailOutbox", () => {
    const originalKey = process.env.RESEND_API_KEY;
    const originalFrom = process.env.EMAIL_FROM;

    beforeEach(() => {
        vi.clearAllMocks();
        process.env.RESEND_API_KEY = "re_test";
        process.env.EMAIL_FROM = "DevCart <receipts@devcart.test>";
        mocks.queryRaw.mockResolvedValue([]);
        mocks.update.mockResolvedValue({});
        mocks.send.mockResolvedValue({ data: { id: "email-1" }, error: null });
    });

    afterEach(() => {
        if (originalKey === undefined) delete process.env.RESEND_API_KEY;
        else process.env.RESEND_API_KEY = originalKey;
        if (originalFrom === undefined) delete process.env.EMAIL_FROM;
        else process.env.EMAIL_FROM = originalFrom;
    });

    it("sends claimed emails and marks them sent", async () => {
        mocks.queryRaw.mockResolvedValue([makeEmail()]);

        const result = await processEmailOutbox();

        expect(mocks.send).toHaveBeenCalledWith({
            from: "DevCart <receipts@devcart.test>",
            to: "buyer@example.com",
            subject: "Receipt",
            html: "<p>Receipt</p>",
            text: "Receipt",
        });
        expect(mocks.update).toHaveBeenCalledWith({
            where: { id: "email-1" },
            data: {
                status: "SENT",
                sentAt: expect.any(Date),
                lastError: null,
            },
        });
        expect(result).toEqual({ sent: 1, failed: 0 });
    });

    it("schedules a retry when the provider reports an error", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.queryRaw.mockResolvedValue([makeEmail()]);
        mocks.send.mockResolvedValue({
            data: null,
            error: { name: "validation_error", message: "provider down" },
        });

        const result = await processEmailOutbox();

        expect(mocks.update).toHaveBeenCalledWith({
            where: { id: "email-1" },
            data: {
                status: "PENDING",
                attempts: 1,
                nextAttemptAt: expect.any(Date),
                lastError: "provider down",
            },
        });
        expect(result).toEqual({ sent: 0, failed: 1 });
        expect(consoleError).toHaveBeenCalled();
    });

    it("marks an email failed after the final retry", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.queryRaw.mockResolvedValue([makeEmail({ attempts: 4 })]);
        mocks.send.mockRejectedValue(new Error("network error"));

        const result = await processEmailOutbox();

        expect(mocks.update).toHaveBeenCalledWith({
            where: { id: "email-1" },
            data: {
                status: "FAILED",
                attempts: 5,
                nextAttemptAt: expect.any(Date),
                lastError: "network error",
            },
        });
        expect(result).toEqual({ sent: 0, failed: 1 });
    });

    it("returns zero counts when nothing is due", async () => {
        const result = await processEmailOutbox();

        expect(result).toEqual({ sent: 0, failed: 0 });
        expect(mocks.send).not.toHaveBeenCalled();
    });
});
