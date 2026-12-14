import { randomUUID } from "crypto";

export function slugify(value: string): string {
    const base = value
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 80);

    return base || "product";
}

export function createProductSlug(title: string): string {
    return `${slugify(title)}-${randomUUID().slice(0, 8)}`;
}
