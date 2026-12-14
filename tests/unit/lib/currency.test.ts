import { describe, expect, it } from "vitest";
import { CHECKOUT_CURRENCY, formatCurrency } from "@/lib/currency";

describe("formatCurrency", () => {
    it("uses INR", () => {
        expect(CHECKOUT_CURRENCY).toBe("inr");
    });

    it.each([
        [0, "₹0"],
        [5, "₹0.05"],
        [1999, "₹19.99"],
        [100000, "₹1,000"],
        [123456789, "₹12,34,567.89"],
    ])("formats %i cents as %s", (cents, expected) => {
        expect(formatCurrency(cents)).toBe(expected);
    });
});
