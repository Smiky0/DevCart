import { describe, expect, it } from "vitest";
import { PurchaseEventType } from "@/lib/generated/prisma/enums";
import { orderUrl } from "@/lib/email/links";
import { buildPurchaseEventEmail, buildReceiptEmail } from "@/lib/email/templates";

const orderHref = "https://devcart.test/orders/purchase-1";

describe("buildReceiptEmail", () => {
    it("itemizes the order and links to the receipt", () => {
        const email = buildReceiptEmail({
            purchaseId: "purchase-1",
            items: [
                { title: "UI Kit", sellerName: "Ada", amountCents: 1999 },
                { title: "Icons", sellerName: "Grace", amountCents: 501 },
            ],
            totalCents: 2500,
            orderUrl: orderHref,
        });

        expect(email.subject).toContain("receipt");
        expect(email.text).toContain("UI Kit by Ada");
        expect(email.text).toContain("Total paid");
        expect(email.html).toContain("UI Kit");
        expect(email.html).toContain(orderHref);
    });

    it("escapes product titles in the HTML body", () => {
        const email = buildReceiptEmail({
            purchaseId: "purchase-1",
            items: [
                {
                    title: "<script>alert('x')</script>",
                    sellerName: "Ada & Co",
                    amountCents: 100,
                },
            ],
            totalCents: 100,
            orderUrl: orderHref,
        });

        expect(email.html).not.toContain("<script>");
        expect(email.html).toContain("&lt;script&gt;");
        expect(email.html).toContain("Ada &amp; Co");
    });
});

describe("buildPurchaseEventEmail", () => {
    const base = {
        purchaseId: "purchase-1",
        totalCents: 2500,
        refundedAmountCents: 0,
        orderUrl: orderHref,
    };

    it("describes a partial refund and keeps access", () => {
        const email = buildPurchaseEventEmail({
            ...base,
            event: PurchaseEventType.REFUND,
            refundedAmountCents: 1000,
        });

        expect(email.subject).toContain("partially refunded");
        expect(email.text).toContain("downloads remain available");
    });

    it("describes a full refund and revoked access", () => {
        const email = buildPurchaseEventEmail({
            ...base,
            event: PurchaseEventType.REFUND,
            refundedAmountCents: 2500,
        });

        expect(email.text).toContain("no longer available");
    });

    it("notifies about a dispute and paused access", () => {
        const email = buildPurchaseEventEmail({
            ...base,
            event: PurchaseEventType.DISPUTE_OPENED,
        });

        expect(email.subject).toContain("dispute");
        expect(email.text).toContain("paused");
    });

    it("notifies when a dispute is won", () => {
        const email = buildPurchaseEventEmail({
            ...base,
            event: PurchaseEventType.DISPUTE_WON,
        });

        expect(email.text).toContain("available again");
    });

    it("notifies when a dispute is lost", () => {
        const email = buildPurchaseEventEmail({
            ...base,
            event: PurchaseEventType.DISPUTE_LOST,
            refundedAmountCents: 2500,
        });

        expect(email.text).toContain("no longer available");
    });
});

describe("orderUrl", () => {
    it("builds an absolute order URL without duplicate slashes", () => {
        const original = process.env.NEXT_PUBLIC_APP_URL;
        process.env.NEXT_PUBLIC_APP_URL = "https://devcart.test/";

        expect(orderUrl("purchase-1")).toBe(orderHref);

        if (original === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
        else process.env.NEXT_PUBLIC_APP_URL = original;
    });
});
