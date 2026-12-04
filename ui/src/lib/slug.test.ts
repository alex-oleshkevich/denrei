import { expect, test } from "vitest"
import { sanitizeSlug, slugify } from "./slug"

test("derives a lowercase dashed slug", () => {
    expect(slugify("Alex's Workspace!")).toBe("alexs-workspace")
    expect(slugify("  Café  Déjà vu ")).toBe("cafe-deja-vu")
})

test("caps the length and never ends on a dash", () => {
    const slug = slugify(`${"a".repeat(47)} b`)
    expect(slug.length).toBeLessThanOrEqual(48)
    expect(slug.endsWith("-")).toBe(false)
})

test("sanitizes as you type", () => {
    expect(sanitizeSlug("Acme  Inc")).toBe("acme-inc")
    expect(sanitizeSlug("--a--b-")).toBe("a-b-")
})
