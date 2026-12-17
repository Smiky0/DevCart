import { HeadObjectCommand } from "@aws-sdk/client-s3";
import { r2 } from "@/lib/cloudflareR2";
import { MAX_PRODUCT_FILE_SIZE, MAX_PRODUCT_IMAGES } from "@/lib/upload/limits";
import { isTempStorageKey } from "./storage";

export interface StoredProductFile {
    fileName: string;
    fileSize: number;
    storageKey: string;
}

/**
 * Verifies the client's claimed temp upload exists in R2 with the exact size
 * it claims. Temp keys only, because permanent `uploads/` keys are created by
 * the server during promote, never accepted from the client.
 */
export async function verifyProductFile(
    file: StoredProductFile,
    userId: string,
): Promise<boolean> {
    if (!isTempStorageKey(file.storageKey, userId)) return false;
    if (!Number.isInteger(file.fileSize) || file.fileSize <= 0) return false;
    if (file.fileSize > MAX_PRODUCT_FILE_SIZE) return false;

    try {
        const head = await r2.send(
            new HeadObjectCommand({
                Bucket: process.env.R2_PRIVATE_BUCKET,
                Key: file.storageKey,
            }),
        );
        return head.ContentLength === file.fileSize;
    } catch {
        return false;
    }
}

export function isValidImageKey(key: string, userId: string): boolean {
    return isTempStorageKey(key, userId);
}

export { MAX_PRODUCT_FILE_SIZE, MAX_PRODUCT_IMAGES };
