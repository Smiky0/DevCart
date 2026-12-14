import { DEFAULT_CATEGORIES } from "@/lib/categories";
import { z } from "zod";
import { MAX_PRODUCT_FILE_SIZE, MAX_PRODUCT_IMAGES } from "@/lib/upload/limits";

export const MAX_TITLE_LENGTH = 120;
export const MAX_DESCRIPTION_LENGTH = 5000;
export const MAX_PRICE_CENTS = 10_000_000;

const categoryNames = new Set(DEFAULT_CATEGORIES.map((category) => category.name));

export const productInputSchema = z.object({
    title: z
        .string()
        .trim()
        .min(1, "All fields are required.")
        .max(MAX_TITLE_LENGTH, `Title must be at most ${MAX_TITLE_LENGTH} characters.`),
    description: z
        .string()
        .trim()
        .min(1, "All fields are required.")
        .max(
            MAX_DESCRIPTION_LENGTH,
            `Description must be at most ${MAX_DESCRIPTION_LENGTH} characters.`,
        ),
    price: z
        .string()
        .trim()
        .min(1, "All fields are required.")
        .refine(
            (value) => Number.isFinite(Number(value)) && Number(value) > 0,
            "Price must be a positive number.",
        )
        .transform((value) => Math.round(Number(value) * 100))
        .refine((cents) => cents <= MAX_PRICE_CENTS, "Price is too high."),
    category: z
        .string()
        .trim()
        .min(1, "All fields are required.")
        .refine((value) => categoryNames.has(value), "Invalid category."),
    fileName: z
        .string()
        .trim()
        .min(1, "A product file is required.")
        .max(255, "Invalid product file."),
    fileSize: z
        .string()
        .trim()
        .min(1, "A product file is required.")
        .transform(Number)
        .refine(
            (size) => Number.isInteger(size) && size > 0 && size <= MAX_PRODUCT_FILE_SIZE,
            "Invalid product file.",
        ),
    storageKey: z.string().trim().min(1, "A product file is required."),
});

export const productImagesSchema = z
    .array(z.string().trim().min(1))
    .min(1, "Invalid image data.")
    .max(MAX_PRODUCT_IMAGES, "Invalid image data.");

export function firstIssueMessage(error: z.ZodError): string {
    return error.issues[0]?.message ?? "Invalid input.";
}
