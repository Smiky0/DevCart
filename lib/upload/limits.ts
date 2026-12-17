export const MAX_PRODUCT_FILE_SIZE = 150 * 1024 * 1024;
export const MAX_COVER_IMAGE_SIZE = 5 * 1024 * 1024;
export const MAX_PRODUCT_IMAGES = 5;

// Cover keys are random UUIDs that are never reused, so browsers and CDNs can
// cache them indefinitely. Sent as an unsigned standard header on the public
// presigned PUT (only x-amz-* headers are signature-bound; Content-Type
// already works the same way) and preserved by the temp→uploads promote copy.
export const COVER_CACHE_CONTROL = "public, max-age=31536000, immutable";
