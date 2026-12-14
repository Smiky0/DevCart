import { getSessionUser } from "@/lib/auth/session";
import { r2 } from "@/lib/cloudflareR2";
import prisma from "@/lib/prisma";
import { ACCESS_GRANTING_PURCHASE_STATUSES } from "@/lib/purchases/access";
import { checkRateLimit } from "@/lib/rateLimitCheck";
import { downloadRatelimit } from "@/lib/ratelimit";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { NextRequest, NextResponse } from "next/server";
import path from "path";

function contentDisposition(fileName: string): string {
    const fallback = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\\r\n]/g, "_");
    const encoded = encodeURIComponent(fileName).replace(
        /['()*]/g,
        (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export async function GET(
    _req: NextRequest,
    {
        params,
    }: {
        params: Promise<{ assetId: string }>;
    },
) {
    const user = await getSessionUser();
    const userId = user?.id;
    if (!userId) {
        return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    const { allowed } = await checkRateLimit(downloadRatelimit, userId, "download");
    if (!allowed) {
        return NextResponse.json(
            {
                error: "Too many download requests, try again after few minutes.",
            },
            { status: 429 },
        );
    }

    const { assetId } = await params;

    try {
        const fileAsset = await prisma.fileAsset.findUnique({
            where: { id: assetId },
            select: {
                productId: true,
                storageKey: true,
                fileName: true,
                product: { select: { sellerId: true } },
            },
        });

        if (!fileAsset) {
            return NextResponse.json({ error: "Asset not found" }, { status: 404 });
        }

        const isSeller = fileAsset.product.sellerId === userId;
        const purchaseItem = await prisma.purchaseItem.findFirst({
            where: {
                productId: fileAsset.productId,
                purchase: {
                    buyerId: userId,
                    status: { in: ACCESS_GRANTING_PURCHASE_STATUSES },
                },
            },
            select: { id: true },
        });

        if (!isSeller && !purchaseItem) {
            return NextResponse.json(
                { error: "You haven't purchased this product" },
                { status: 403 },
            );
        }

        const command = new GetObjectCommand({
            Bucket: process.env.R2_PRIVATE_BUCKET,
            Key: fileAsset.storageKey,
        });

        const r2Response = await r2.send(command);

        if (!r2Response.Body) {
            return NextResponse.json(
                { error: "File not found in storage" },
                { status: 404 },
            );
        }

        const ext = path.extname(fileAsset.fileName).toLowerCase();
        const mimeTypes: Record<string, string> = {
            ".zip": "application/zip",
            ".pdf": "application/pdf",
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".gif": "image/gif",
            ".svg": "image/svg+xml",
            ".mp4": "video/mp4",
            ".mp3": "audio/mpeg",
            ".psd": "application/octet-stream",
            ".ai": "application/postscript",
            ".fig": "application/octet-stream",
            ".sketch": "application/octet-stream",
        };
        const contentType =
            r2Response.ContentType?.startsWith("text/html") ||
            r2Response.ContentType?.startsWith("application/xhtml")
                ? "application/octet-stream"
                : r2Response.ContentType || mimeTypes[ext] || "application/octet-stream";

        const stream = r2Response.Body.transformToWebStream() as ReadableStream;

        return new NextResponse(stream, {
            headers: {
                "Content-Type": contentType,
                "Content-Disposition": contentDisposition(fileAsset.fileName),
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "private, no-store",
                ...(r2Response.ContentLength && {
                    "Content-Length": r2Response.ContentLength.toString(),
                }),
            },
        });
    } catch {
        return NextResponse.json(
            { error: "Unable to fetch assets from server." },
            { status: 500 },
        );
    }
}
