const MAX_SLUG_LENGTH = 48

/** A workspace slug from its name: `^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$`, the shape the server accepts. */
export function slugify(name: string): string {
    return name
        .normalize("NFKD")
        .replace(/[\u0300-\u036f']/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .slice(0, MAX_SLUG_LENGTH)
        .replace(/^-+|-+$/g, "")
}

/** Cleans a slug as it is typed: allowed characters only, no doubled or leading dashes; a trailing dash stays so the user can keep typing. */
export function sanitizeSlug(typed: string): string {
    return typed
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/-{2,}/g, "-")
        .replace(/^-+/, "")
        .slice(0, MAX_SLUG_LENGTH)
}
