// Writes the component catalog of the design editor for the server; `--check` fails when the file is old.
import { readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { createServer } from "vite"

const root = fileURLToPath(new URL("..", import.meta.url))
const target = fileURLToPath(new URL("../../resources/mockup-catalog.json", import.meta.url))

// Without the config of the app, whose router plugin writes files.
const server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    resolve: {
        alias: [
            { find: "@", replacement: fileURLToPath(new URL("../src", import.meta.url)) },
            {
                find: /^cn$/,
                replacement: fileURLToPath(new URL("../../packages/kit/src/lib/utils.ts", import.meta.url)),
            },
        ],
    },
})

let catalog
try {
    const { CATALOG } = await server.ssrLoadModule("/src/features/plans/design/catalog/catalog.ts")
    const { ICONS } = await server.ssrLoadModule("/src/features/plans/design/catalog/icons.tsx")
    catalog = {
        components: CATALOG.map(({ type, label, group, options, slots = [] }) => ({
            type,
            label,
            group,
            options: Object.fromEntries(
                Object.entries(options).map(([name, { kind, values, fallback, max }]) => [
                    name,
                    { kind, values, fallback, max },
                ]),
            ),
            slots: slots.map(({ name, label }) => ({ name, label })),
        })),
        icons: Object.keys(ICONS),
    }
} finally {
    await server.close()
}

const json = `${JSON.stringify(catalog, null, 2)}\n`
if (!process.argv.includes("--check")) writeFileSync(target, json)
else if (readFileSync(target, "utf8") !== json) {
    console.error("resources/mockup-catalog.json is old. Run: just mockup-catalog")
    process.exit(1)
}
