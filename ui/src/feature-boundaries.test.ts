import { expect, test } from "vitest"

// Guard: UI layers depend downward only (ui-components skill, porting.md, "Layers"). A layer never imports the
// layers above it, and a feature is imported only through its `index.ts` (`@/features/<name>`), never a file inside
// it, so features can reorganise their internals freely. Static and dynamic (`import("…")`) imports count alike.

const sources = import.meta.glob<string>(["./**/*.{ts,tsx}", "!./**/*.test.ts"], {
    query: "?raw",
    import: "default",
    eager: true,
})

/** Layer (path prefix under src/) → `@/` paths it must never import. */
const FORBIDDEN: Record<string, string[]> = {
    "components/ui/": ["components/app", "containers", "features", "collections", "layouts", "overlays", "routes"],
    "components/app/": ["containers", "features", "collections", "layouts", "overlays", "routes"],
    "containers/": ["features", "layouts", "overlays", "routes"],
}

/** Every `@/…` path a module imports. */
function aliasImports(text: string): string[] {
    return [...text.matchAll(/(?:from\s+|import\(\s*)["']@\/([^"']+)["']/g)].map((m) => m[1] as string)
}

test("scans the source tree", () => {
    expect(Object.keys(sources)).toContain("./components/ui/button.tsx")
})

test("a layer never imports a layer above it", () => {
    const bad: string[] = []
    for (const [file, text] of Object.entries(sources)) {
        const rel = file.slice(2)
        const layer = Object.keys(FORBIDDEN).find((prefix) => rel.startsWith(prefix))
        if (!layer) continue
        for (const path of aliasImports(text)) {
            if (FORBIDDEN[layer]?.some((above) => path === above || path.startsWith(`${above}/`))) {
                bad.push(`${rel} → @/${path}`)
            }
        }
    }
    expect(bad, "move the shared piece down a layer instead").toEqual([])
})

test("a feature is imported only through its index", () => {
    const bad: string[] = []
    for (const [file, text] of Object.entries(sources)) {
        const rel = file.slice(2)
        const own = rel.startsWith("features/") ? rel.split("/")[1] : undefined
        for (const path of aliasImports(text)) {
            const [layer, feature, ...rest] = path.split("/")
            if (layer === "features" && feature !== own && rest.length > 0) bad.push(`${rel} → @/${path}`)
        }
    }
    expect(bad, "import the feature's index (`@/features/<name>`)").toEqual([])
})
