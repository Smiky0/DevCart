import { describe, expect, it } from "vitest";
import {
    CART_ISSUE_MESSAGES,
    resolveCartLineIssue,
    toCartRejection,
} from "@/lib/cart/rules";

const userId = "user-1";

describe("resolveCartLineIssue", () => {
    it("accepts a published product from another seller that is not owned", () => {
        expect(
            resolveCartLineIssue(
                { sellerId: "seller-1", isPublished: true },
                userId,
                false,
            ),
        ).toBeNull();
    });

    it("rejects an unpublished product", () => {
        expect(
            resolveCartLineIssue(
                { sellerId: "seller-1", isPublished: false },
                userId,
                false,
            ),
        ).toBe("unpublished");
    });

    it("rejects the seller's own product", () => {
        expect(
            resolveCartLineIssue({ sellerId: userId, isPublished: true }, userId, false),
        ).toBe("own-product");
    });

    it("rejects a product the buyer already owns", () => {
        expect(
            resolveCartLineIssue(
                { sellerId: "seller-1", isPublished: true },
                userId,
                true,
            ),
        ).toBe("already-owned");
    });

    it("reports unpublished before ownership", () => {
        expect(
            resolveCartLineIssue(
                { sellerId: "seller-1", isPublished: false },
                userId,
                true,
            ),
        ).toBe("unpublished");
    });
});

describe("toCartRejection", () => {
    it("maps each line issue to its action status", () => {
        expect(toCartRejection("unpublished")).toBe("unavailable");
        expect(toCartRejection("own-product")).toBe("own-product");
        expect(toCartRejection("already-owned")).toBe("owned");
    });
});

describe("CART_ISSUE_MESSAGES", () => {
    it("has a message for every issue", () => {
        expect(Object.keys(CART_ISSUE_MESSAGES)).toEqual([
            "unpublished",
            "own-product",
            "already-owned",
        ]);
    });
});
