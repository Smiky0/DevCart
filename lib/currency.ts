export const CHECKOUT_CURRENCY = "inr";

const currencyFormatter = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: CHECKOUT_CURRENCY,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
});

export function formatCurrency(cents: number): string {
    return currencyFormatter.format(cents / 100);
}
