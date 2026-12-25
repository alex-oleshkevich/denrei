import type { Plugin } from "vite"

const HASH_BYTES = 8

/** Tells the service worker which files to keep for an offline start: the page and our own code; editor languages, diagrams and the like are kept on first use. */
export function serviceWorkerPlugin(): Plugin {
    let base = "/"
    return {
        name: "denrei-service-worker",
        apply: "build",
        enforce: "post",
        configResolved(config) {
            base = config.base
        },
        async generateBundle(_, bundle) {
            const worker = bundle["sw.js"]
            const page = bundle["index.html"]
            if (worker?.type !== "chunk" || page?.type !== "asset") return

            const files = new Set<string>()
            const add = (fileName: string) => {
                const chunk = bundle[fileName]
                if (chunk?.type !== "chunk" || files.has(fileName)) return
                files.add(fileName)
                for (const css of chunk.viteMetadata?.importedCss ?? []) files.add(css)
                for (const imported of chunk.imports) add(imported)
            }
            for (const chunk of Object.values(bundle)) {
                if (chunk === worker || chunk.type !== "chunk") continue
                if (chunk.moduleIds.some((id) => id.startsWith("/") && !id.includes("/node_modules/"))) {
                    add(chunk.fileName)
                }
            }
            for (const fileName of Object.keys(bundle)) {
                if (/inter-latin-wght.*\.woff2$/.test(fileName)) files.add(fileName)
            }

            const precache = JSON.stringify([...files].sort().map((fileName) => base + fileName))
            const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(precache + page.source))
            const version = Array.from(new Uint8Array(digest, 0, HASH_BYTES), (byte) => byte.toString(16)).join("")
            worker.code = worker.code
                .replaceAll("__PRECACHE__", () => precache)
                .replaceAll("__VERSION__", JSON.stringify(version))
        },
    }
}
