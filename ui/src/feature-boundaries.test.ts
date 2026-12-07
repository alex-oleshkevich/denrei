import { expect, test } from "vitest"

// Guard: UI layers depend downward only (ui-components skill, porting.md, "Layers"). A layer never imports the
// layers above it, and a feature is imported only through its `index.ts` (`@/features/<name>`), never a file inside
// it, so features can reorganise their internals freely. Static and dynamic (`import("…")`) imports count alike.

const sources = import.meta.glob<string>(["./**/*.{ts,tsx}", "!./**/*.test.ts"], {
    query: "?raw",
    import: "default",
    eager: true,
})

const kitSources = import.meta.glob<string>(
    ["../../packages/kit/src/**/*.{ts,tsx}", "!../../packages/kit/src/**/*.test.ts"],
    {
        query: "?raw",
        import: "default",
        eager: true,
    },
)

const editorSources = import.meta.glob<string>(
    ["../../packages/denrei-editor/src/**/*.{ts,tsx}", "!../../packages/denrei-editor/src/**/*.test.ts"],
    {
        query: "?raw",
        import: "default",
        eager: true,
    },
)

/** Layer (path prefix under src/) → `@/` paths it must never import. */
const FORBIDDEN: Record<string, string[]> = {
    "containers/": ["features", "layouts", "overlays", "routes"],
}

/** Every `@/…` path a module imports. */
function aliasImports(text: string): string[] {
    return [...text.matchAll(/(?:from\s+|import\(\s*)["']@\/([^"']+)["']/g)].map((m) => m[1] as string)
}

/** Imports of a workspace package that reach the app (`@/`, or a relative path out of `root`), or that `isForbidden`. */
function packageImportViolations(
    packageSources: Record<string, string>,
    root: string,
    isForbidden: (rel: string, target: string) => boolean = () => false,
): string[] {
    const bad: string[] = []
    for (const [file, text] of Object.entries(packageSources)) {
        const rel = file.slice(root.length)
        for (const match of text.matchAll(/(?:from\s+|import\(\s*)["']([^"']+)["']/g)) {
            const spec = match[1] as string
            const target = new URL(spec, `file:///package/${rel}`).pathname
            const escapes =
                spec.startsWith(".") && !target.startsWith("/package/") && !spec.endsWith("/.storybook/preview")
            if (spec.startsWith("@/") || escapes || isForbidden(rel, target)) bad.push(`${rel} → ${spec}`)
        }
    }
    return bad
}

test("scans the source tree", () => {
    expect(Object.keys(sources)).toContain("./layouts/AppShell.tsx")
    expect(Object.keys(kitSources)).toContain("../../packages/kit/src/components/ui/button.tsx")
    expect(Object.keys(editorSources)).toContain("../../packages/denrei-editor/src/DocumentEditor.tsx")
})

test("the library imports nothing from the app", () => {
    const bad = packageImportViolations(
        kitSources,
        "../../packages/kit/src/",
        (rel, target) => rel.startsWith("components/ui/") && target.startsWith("/package/components/app"),
    )
    expect(bad, "the library depends only on itself and npm packages: move the shared piece into it").toEqual([])
})

test("the editor imports only itself, npm packages and the kit", () => {
    const bad = packageImportViolations(editorSources, "../../packages/denrei-editor/src/")
    expect(bad, "the editor depends only on itself, npm packages and @denrei/kit").toEqual([])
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
