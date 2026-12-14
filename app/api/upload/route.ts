import { getRegisteredUser } from "@/lib/auth/session";
import { r2 } from "@/lib/cloudflareR2";
import { checkRateLimit } from "@/lib/rateLimitCheck";
import { uploadRatelimit } from "@/lib/ratelimit";
import { uploadErrorMessage, uploadRequestSchema } from "@/lib/upload/policy";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
    const user = await getRegisteredUser();
    const userId = user?.id;
    if (!userId) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { allowed } = await checkRateLimit(uploadRatelimit, userId, "upload");
    if (!allowed) {
        return NextResponse.json(
            { error: "Too many requests, try again after few minutes." },
            { status: 429 },
        );
    }

    try {
        const parsed = uploadRequestSchema.safeParse(await request.json());
        if (!parsed.success) {
            return NextResponse.json(
                { error: uploadErrorMessage(parsed.error) },
                { status: 400 },
            );
        }

        const { filename, fileType, fileSize, isPrivate } = parsed.data;
        const sanitizedFileName = filename.replace(/[^a-zA-Z0-9._-]/g, "_");

        const bucketName = isPrivate
            ? process.env.R2_PRIVATE_BUCKET
            : process.env.R2_PUBLIC_BUCKET;
        const fileKey = `uploads/${userId}/${randomUUID()}`;

        const metadata = {
            originalfilename: sanitizedFileName,
            uploadedby: userId,
        };

        const command = new PutObjectCommand({
            Bucket: bucketName,
            Key: fileKey,
            ContentType: fileType,
            ContentLength: fileSize,
            Metadata: metadata,
        });
        const signedUrl = await getSignedUrl(r2, command, {
            expiresIn: 60,
            unhoistableHeaders: new Set([
                "x-amz-meta-originalfilename",
                "x-amz-meta-uploadedby",
            ]),
        });

        return NextResponse.json({
            url: signedUrl,
            key: fileKey,
            metadata: metadata,
        });
    } catch (error) {
        console.error("Failed to generate presigned upload URL:", error);
        return NextResponse.json(
            { error: "Error generating upload URL" },
            { status: 500 },
        );
    }
}
