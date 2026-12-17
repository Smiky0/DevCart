import { CopyObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { r2 } from "@/lib/cloudflareR2";
import { isOwnedStorageKey, isTempStorageKey } from "@/lib/product/storage";

/**
 * Maps a validated temp key (`temp/<userId>/<object>`) to its permanent key
 * (`uploads/<userId>/<object>`). The object name is preserved so a promoted
 * file keeps the identity it was uploaded with.
 */
export function tempToFinalKey(tempKey: string, userId: string): string {
    return `uploads/${userId}/${tempKey.slice(`temp/${userId}/`.length)}`;
}

/**
 * Server-side promote: copy a verified temp object into the permanent
 * namespace. The client can only ever write to `temp/`; permanent keys are
 * produced here and nowhere else.
 *
 * Returns the final key on success, or null when the key is not a valid temp
 * key for this user or the copy fails.
 */
export async function promoteObject(
    bucket: string | undefined,
    tempKey: string,
    userId: string,
): Promise<string | null> {
    if (!bucket) return null;
    if (!isTempStorageKey(tempKey, userId)) return null;

    const finalKey = tempToFinalKey(tempKey, userId);
    if (!isOwnedStorageKey(finalKey, userId)) return null;

    try {
        await r2.send(
            new CopyObjectCommand({
                Bucket: bucket,
                CopySource: `${bucket}/${tempKey}`,
                Key: finalKey,
            }),
        );
        return finalKey;
    } catch (error) {
        console.error(`Failed to promote ${tempKey} to ${finalKey}:`, error);
        return null;
    }
}

/**
 * Best-effort delete used for temp cleanup after a successful listing and for
 * rolling back promoted objects when a later step fails. Failures are logged
 * and swallowed: an orphan here is bounded and swept by the bucket lifecycle
 * rule (temp) or a later cleanup pass (promoted).
 */
export async function deleteObjectQuietly(
    bucket: string | undefined,
    key: string,
): Promise<void> {
    if (!bucket) return;
    try {
        await r2.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    } catch (error) {
        console.error(`Failed to delete ${key} from ${bucket}:`, error);
    }
}
