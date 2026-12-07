import { expect, test } from "vitest"

const KIT = "../../packages/kit/src/"
const EDITOR = "../../packages/denrei-editor/src/"

function sourcePath(path: string): string {
    if (path.startsWith(KIT)) return `./${path.slice(KIT.length)}`
    if (path.startsWith(EDITOR)) return `./denrei-editor/${path.slice(EDITOR.length)}`
    return path
}

const files = Object.fromEntries(
    Object.entries(
        import.meta.glob<string>(
            [
                "./**/*.tsx",
                "../../packages/kit/src/**/*.tsx",
                "../../packages/denrei-editor/src/**/*.tsx",
                "!./**/*.test.tsx",
                "!../../packages/kit/src/**/*.test.tsx",
                "!../../packages/denrei-editor/src/**/*.test.tsx",
            ],
            {
                query: "?raw",
                import: "default",
                eager: true,
            },
        ),
    ).map(([path, source]) => [sourcePath(path), source]),
)

const LAYERS = ["components/app/", "containers/", "layouts/", "overlays/", "features/", "denrei-editor/"]

const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/"))
const isStory = (path: string) => path.endsWith(".stories.tsx")

function components(source: string): string[] {
    return [...source.matchAll(/^export (?:const|function|class) ([A-Z][A-Za-z0-9]*)\b(?! = createContext\b)/gm)]
        .map((m) => m[1] as string)
        .filter((name) => /[a-z]/.test(name))
}

function importedNames(source: string): string[] {
    return [...source.matchAll(/import\s+(?:type\s+)?([^;]*?)\s+from\s+["'][^"']+["']/g)].flatMap((m) =>
        (m[1] as string)
            .replace(/[{}]/g, ",")
            .split(",")
            .map(
                (part) =>
                    part
                        .trim()
                        .replace(/^type\s+/, "")
                        .split(/\s+as\s+/)[0]
                        ?.trim() ?? "",
            )
            .filter(Boolean),
    )
}

test("every primitive in components/ui has a story file", () => {
    const missing = Object.keys(files)
        .filter((path) => path.startsWith("./components/ui/") && !isStory(path))
        .filter((path) => !(path.replace(/\.tsx$/, ".stories.tsx") in files))
    expect(missing, "add <name>.stories.tsx next to the primitive").toEqual([])
})

test("every exported component above components/ui has a story in its folder", () => {
    const covered = new Map<string, Set<string>>()
    for (const [path, source] of Object.entries(files)) {
        if (!isStory(path)) continue
        const set = covered.get(folderOf(path)) ?? new Set<string>()
        for (const name of importedNames(source)) set.add(name)
        covered.set(folderOf(path), set)
    }
    const missing: string[] = []
    for (const [path, source] of Object.entries(files)) {
        if (isStory(path) || !LAYERS.some((layer) => path.startsWith(`./${layer}`))) continue
        const inFolder = covered.get(folderOf(path)) ?? new Set<string>()
        for (const name of components(source)) if (!inFolder.has(name)) missing.push(`${path}: ${name}`)
    }
    expect(missing, "add a story next to the component that renders it").toEqual([])
})

test("every route with a page has a page story", () => {
    const storied = new Set(
        Object.entries(files)
            .filter(([path]) => path.endsWith(".page.stories.tsx"))
            .flatMap(([, source]) => [...source.matchAll(/from\s+["']@\/routes\/([^"']+)["']/g)].map((m) => m[1])),
    )
    const missing = Object.entries(files)
        .filter(([path, source]) => path.startsWith("./routes/") && /\bcomponent:/.test(source))
        .map(([path]) => path.slice("./routes/".length, -".tsx".length))
        .filter((route) => route !== "__root" && !route.endsWith("/route") && !storied.has(route))
    expect(missing, "add a Pages/… story in *.page.stories.tsx that imports the route's Route").toEqual([])
})

test("every story has a title in the sidebar", () => {
    const missing = Object.entries(files)
        .filter(([path]) => isStory(path))
        .filter(([, source]) => !/\btitle:\s*["'](?:Primitives|Layout|Components|Blocks|Pages)\//.test(source))
        .map(([path]) => path)
    expect(missing, "add a Primitives/, Layout/, Components/, Blocks/ or Pages/ title to every story").toEqual([])
})
