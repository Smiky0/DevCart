import { z } from "zod";
import { MAX_COVER_IMAGE_SIZE, MAX_PRODUCT_FILE_SIZE } from "@/lib/upload/limits";

const BLOCKED_EXTENSIONS = new Set([
    "exe",
    "dll",
    "bat",
    "cmd",
    "com",
    "msi",
    "scr",
    "ps1",
    "sh",
]);

export const uploadRequestSchema = z
    .object({
        filename: z
            .string({ error: "Invalid File" })
            .trim()
            .min(1, "Invalid File")
            .max(255, "Invalid File"),
        fileType: z
            .string({ error: "Invalid file type." })
            .regex(/^[\w.+-]+\/[\w.+-]+$/, "Invalid file type."),
        fileSize: z
            .number()
            .int("File size is invalid.")
            .positive("File size is invalid."),
        isPrivate: z.boolean().default(false),
    })
    .superRefine((value, ctx) => {
        const extension = value.filename.split(".").pop()?.toLowerCase() ?? "";

        if (value.isPrivate) {
            if (value.fileSize > MAX_PRODUCT_FILE_SIZE) {
                ctx.addIssue({
                    code: "custom",
                    message: `File must be at most ${MAX_PRODUCT_FILE_SIZE / 1024 / 1024} MB.`,
                });
            }
            if (BLOCKED_EXTENSIONS.has(extension)) {
                ctx.addIssue({
                    code: "custom",
                    message: "This file type can't be uploaded.",
                });
            }
            return;
        }

        if (!value.fileType.startsWith("image/")) {
            ctx.addIssue({
                code: "custom",
                message: "Cover images must be image files.",
            });
        }
        if (value.fileSize > MAX_COVER_IMAGE_SIZE) {
            ctx.addIssue({
                code: "custom",
                message: `Cover images must be at most ${MAX_COVER_IMAGE_SIZE / 1024 / 1024} MB.`,
            });
        }
    });

export function uploadErrorMessage(error: z.ZodError): string {
    return error.issues[0]?.message ?? "Invalid upload request.";
}
