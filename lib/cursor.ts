import { createHmac, timingSafeEqual } from "crypto";

const VERSION = "v1";

export interface CursorPayload {
    u: string;
    i: string;
}

const MAX_ID_LENGTH = 64;

function getSecret(): string {
    const secret = process.env.CURSOR_SECRET ?? process.env.AUTH_SECRET ?? "";
    if (!secret) {
        throw new Error(
            "Missing CURSOR_SECRET (or AUTH_SECRET fallback) for cursor signing.",
        );
    }
    return secret;
}

function sign(data: string): string {
    return createHmac("sha256", getSecret()).update(data).digest("base64url");
}

export function encodeCursor(payload: CursorPayload): string {
    const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    return `${VERSION}.${body}.${sign(`${VERSION}.${body}`)}`;
}

export function decodeCursor(cursor: unknown): CursorPayload | null {
    if (typeof cursor !== "string") return null;
    const parts = cursor.split(".");
    if (parts.length !== 3) return null;
    const [version, body, signature] = parts;
    if (version !== VERSION || !body || !signature) return null;

    const expected = Buffer.from(sign(`${version}.${body}`));
    const provided = Buffer.from(signature);
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
        return null;
    }

    try {
        const raw = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Record<
            string,
            unknown
        >;
        if (typeof raw.u !== "string" || isNaN(Date.parse(raw.u))) return null;
        if (
            typeof raw.i !== "string" ||
            raw.i.length === 0 ||
            raw.i.length > MAX_ID_LENGTH
        ) {
            return null;
        }
        return { u: raw.u, i: raw.i };
    } catch {
        return null;
    }
}
