import { processEmailOutbox } from "@/lib/email/outbox";
import { NextRequest, NextResponse } from "next/server";

async function handle(request: NextRequest) {
    const secret = process.env.OUTBOX_SECRET;
    if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
        const result = await processEmailOutbox();
        return NextResponse.json(result);
    } catch (error) {
        console.error("Email outbox job failed:", error);
        return NextResponse.json(
            { error: "Email outbox processing failed" },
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
