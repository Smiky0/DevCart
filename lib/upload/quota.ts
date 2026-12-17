import { ListObjectsV2Command } from "@aws-sdk/client-s3";
import { r2 } from "@/lib/cloudflareR2";

// 2 GiB of permanent storage per user across both buckets.
const DEFAULT_MAX_USER_STORAGE_BYTES = 2 * 1024 * 1024 * 1024;

// Safety cap on listing pages per bucket (1000 keys per page): a user prefix
// with more objects than this is treated as over quota rather than paginated
// indefinitely on every upload request.
const MAX_LIST_PAGES = 10;

export function getMaxUserStorageBytes(): number {
    const raw = process.env.MAX_USER_STORAGE_BYTES;
    if (!raw || !raw.trim()) return DEFAULT_MAX_USER_STORAGE_BYTES;
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed <= 0) {
        console.warn(
            `Invalid MAX_USER_STORAGE_BYTES "${raw}"; using default of ${DEFAULT_MAX_USER_STORAGE_BYTES}.`,
        );
        return DEFAULT_MAX_USER_STORAGE_BYTES;
    }
    return parsed;
}

async function listPrefixBytes(
    bucket: string | undefined,
    prefix: string,
): Promise<{ bytes: number; complete: boolean }> {
    if (!bucket) throw new Error("R2 bucket is not configured");

    let bytes = 0;
    let continuationToken: string | undefined;

    for (let page = 0; page < MAX_LIST_PAGES; page++) {
        const result = await r2.send(
            new ListObjectsV2Command({
                Bucket: bucket,
                Prefix: prefix,
                ...(continuationToken && { ContinuationToken: continuationToken }),
            }),
        );
        for (const object of result.Contents ?? []) {
            bytes += object.Size ?? 0;
        }
        if (!result.IsTruncated || !result.NextContinuationToken) {
            return { bytes, complete: true };
        }
        continuationToken = result.NextContinuationToken;
    }

    // Hit the page cap: the true total is unknown and clearly large.
    return { bytes, complete: false };
}

export interface StorageUsage {
    bytes: number;
    /** False when the listing hit the page cap and the sum is a lower bound. */
    complete: boolean;
}

/**
 * Sums the size of every permanent object under `uploads/<userId>/` across
 * both buckets. R2 is the source of truth: the database does not know about
 * orphaned or in-flight uploads, nor cover image sizes.
 *
 * Throws on R2 failures so callers can decide whether to fail open.
 */
export async function getUserStorageUsage(userId: string): Promise<StorageUsage> {
    const prefix = `uploads/${userId}/`;
    const [publicBucket, privateBucket] = await Promise.all([
        listPrefixBytes(process.env.R2_PUBLIC_BUCKET, prefix),
        listPrefixBytes(process.env.R2_PRIVATE_BUCKET, prefix),
    ]);

    return {
        bytes: publicBucket.bytes + privateBucket.bytes,
        complete: publicBucket.complete && privateBucket.complete,
    };
}
