import { formatCurrency } from "@/lib/currency";
import { PurchaseEventType } from "@/lib/generated/prisma/enums";

export interface EmailContent {
    subject: string;
    html: string;
    text: string;
}

export interface ReceiptItem {
    title: string;
    sellerName: string;
    amountCents: number;
}

export interface ReceiptEmailInput {
    purchaseId: string;
    items: ReceiptItem[];
    totalCents: number;
    orderUrl: string;
}

export interface PurchaseEventEmailInput {
    event: Exclude<PurchaseEventType, "PAYMENT_SUCCEEDED">;
    purchaseId: string;
    totalCents: number;
    refundedAmountCents: number;
    orderUrl: string;
}

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function orderLabel(purchaseId: string): string {
    return `#${purchaseId.slice(-8)}`;
}

function layout(body: string): string {
    return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>DevCart</title>
</head>
<body style="margin:0;padding:32px 16px;background:#f6f6f6;font-family:Arial,Helvetica,sans-serif;color:#111;">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:16px;padding:32px;">
<p style="margin:0 0 24px;font-size:20px;font-weight:700;">DevCart</p>
${body}
</div>
</body>
</html>`;
}

function itemRows(items: ReceiptItem[]): string {
    return items
        .map(
            (item) => `<tr>
<td style="padding:12px 0;border-bottom:1px solid #e5e5e5;">
<strong>${escapeHtml(item.title)}</strong><br />
<span style="color:#666;font-size:13px;">by ${escapeHtml(item.sellerName)}</span>
</td>
<td style="padding:12px 0;border-bottom:1px solid #e5e5e5;text-align:right;white-space:nowrap;">${formatCurrency(item.amountCents)}</td>
</tr>`,
        )
        .join("");
}

export function buildReceiptEmail({
    purchaseId,
    items,
    totalCents,
    orderUrl,
}: ReceiptEmailInput): EmailContent {
    const label = orderLabel(purchaseId);
    const subject = `Your DevCart receipt for order ${label}`;
    const text = [
        `Thanks for your purchase. Order ${label} is ready.`,
        "",
        ...items.map(
            (item) =>
                `${item.title} by ${item.sellerName}: ${formatCurrency(item.amountCents)}`,
        ),
        "",
        `Total paid: ${formatCurrency(totalCents)}`,
        `View your receipt and downloads: ${orderUrl}`,
    ].join("\n");

    const html = layout(`
<h1 style="margin:0 0 8px;font-size:24px;">Thanks for your purchase</h1>
<p style="margin:0 0 24px;color:#555;">Order ${escapeHtml(label)} is ready. You can download your files from your order page.</p>
<table style="width:100%;border-collapse:collapse;font-size:14px;">
${itemRows(items)}
<tr>
<td style="padding:16px 0;font-weight:700;">Total paid</td>
<td style="padding:16px 0;text-align:right;font-weight:700;">${formatCurrency(totalCents)}</td>
</tr>
</table>
<p style="margin:24px 0 0;">
<a href="${escapeHtml(orderUrl)}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;">View receipt and downloads</a>
</p>`);

    return { subject, html, text };
}

function refundMessage(
    totalCents: number,
    refundedAmountCents: number,
): { subject: string; intro: string; access: string } {
    if (refundedAmountCents >= totalCents) {
        return {
            subject: "Your DevCart order was refunded",
            intro: `We refunded ${formatCurrency(refundedAmountCents)} for this order.`,
            access: "Downloads for this order are no longer available.",
        };
    }

    return {
        subject: "Your DevCart order was partially refunded",
        intro: `We refunded ${formatCurrency(refundedAmountCents)} of ${formatCurrency(totalCents)} for this order.`,
        access: "Your downloads remain available.",
    };
}

const EVENT_MESSAGES: Record<
    Exclude<PurchaseEventType, "PAYMENT_SUCCEEDED">,
    { subject: string; intro: string; access: string }
> = {
    [PurchaseEventType.DISPUTE_OPENED]: {
        subject: "A payment dispute was opened on your DevCart order",
        intro: "A payment dispute was opened for this order.",
        access: "Downloads are paused while the dispute is reviewed.",
    },
    [PurchaseEventType.DISPUTE_WON]: {
        subject: "Your DevCart order access is active again",
        intro: "The payment dispute for this order was resolved in your favor.",
        access: "Your downloads are available again.",
    },
    [PurchaseEventType.DISPUTE_LOST]: {
        subject: "Your DevCart order was refunded after a dispute",
        intro: "The payment dispute for this order was closed and the payment was refunded.",
        access: "Downloads for this order are no longer available.",
    },
    [PurchaseEventType.REFUND]: {
        subject: "Your DevCart order was refunded",
        intro: "",
        access: "",
    },
};

export function buildPurchaseEventEmail({
    event,
    purchaseId,
    totalCents,
    refundedAmountCents,
    orderUrl,
}: PurchaseEventEmailInput): EmailContent {
    const label = orderLabel(purchaseId);
    const message =
        event === PurchaseEventType.REFUND
            ? refundMessage(totalCents, refundedAmountCents)
            : EVENT_MESSAGES[event];
    const subject = `${message.subject} (${label})`;
    const text = [message.intro, message.access, "", `View your order: ${orderUrl}`].join(
        "\n",
    );
    const html = layout(`
<h1 style="margin:0 0 8px;font-size:24px;">${escapeHtml(message.subject)}</h1>
<p style="margin:0 0 16px;color:#555;">Order ${escapeHtml(label)}</p>
<p style="margin:0 0 8px;">${escapeHtml(message.intro)}</p>
<p style="margin:0 0 24px;">${escapeHtml(message.access)}</p>
<p style="margin:0;">
<a href="${escapeHtml(orderUrl)}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;">View order</a>
</p>`);

    return { subject, html, text };
}
