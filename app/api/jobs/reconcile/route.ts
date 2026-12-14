import { scheduleOutboxProcessing } from "@/lib/email/outbox";
import { reconcileStripe } from "@/lib/reconciliation/service";
import { NextRequest, NextResponse } from "next/server";

async function handle(request: NextRequest) {
    const secret = process.env.RECONCILIATION_SECRET;
    if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
        const result = await reconcileStripe();
        if (result.checkout.fulfilled > 0 || result.refunds.updated > 0) {
            scheduleOutboxProcessing();
        }
        return NextResponse.json(result);
    } catch (error) {
        console.error("Stripe reconciliation job failed:", error);
        return NextResponse.json(
            { error: "Stripe reconciliation failed" },
            { status: 500 },
        );
    }
}

export function GET(request: NextRequest) {
    return handle(request);
}

export function POST(request: NextRequest) {
    return handle(request);
}
