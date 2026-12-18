import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { build } from "vite"

await build({
    configFile: false,
    envDir: false,
    base: "/relay/",
    plugins: [react(), tailwindcss()],
    resolve: {
        alias: [
            { find: "@", replacement: resolve("../src") },
            { find: /^cn$/, replacement: resolve("../../packages/kit/src/lib/utils.ts") },
        ],
    },
    build: { outDir: "../../var/identity/relay", emptyOutDir: true, reportCompressedSize: false },
    logLevel: "warn",
})
