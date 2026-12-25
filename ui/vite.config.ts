import tailwindcss from "@tailwindcss/vite"
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { serviceWorkerPlugin } from "./service-worker-plugin"

const SERVER_URL = "http://127.0.0.1:8040"

export default defineConfig(({ command }) => ({
    base: command === "build" ? "/vendor/app/" : "/",
    plugins: [
        tanstackRouter({ target: "react", autoCodeSplitting: true }),
        react(),
        tailwindcss(),
        serviceWorkerPlugin(),
    ],
    build: {
        rolldownOptions: {
            input: { index: "index.html", sw: "src/pwa/service-worker.ts" },
            output: {
                // The server gives the worker out at /sw.js, so its name has no hash.
                entryFileNames: ({ name }) => (name === "sw" ? "sw.js" : "assets/[name]-[hash].js"),
            },
        },
    },
    // `changeOrigin: false` keeps the browser's Host, which the server checks against APP_URL.
    server: {
        proxy: {
            "/api": { target: SERVER_URL, changeOrigin: false, ws: true },
            "/up": { target: SERVER_URL, changeOrigin: false },
        },
    },
    resolve: {
        alias: [
            { find: "@", replacement: new URL("./src", import.meta.url).pathname },
            // shadcn primitives import the bare "cn" package; send them to the kit engine that knows our custom tokens.
            { find: /^cn$/, replacement: new URL("../packages/kit/src/lib/utils.ts", import.meta.url).pathname },
        ],
    },
    // The editor loads lazily, so without this Vite finds its packages mid-run and reloads the page.
    optimizeDeps: {
        include: [
            "@denrei/editor > @floating-ui/dom",
            "@denrei/editor > @tiptap/core",
            "@denrei/editor > @tiptap/extension-list",
            "@denrei/editor > @tiptap/extensions",
            "@denrei/editor > @tiptap/markdown",
            "@denrei/editor > @tiptap/pm/state",
            "@denrei/editor > @tiptap/react",
            "@denrei/editor > @tiptap/starter-kit",
            "@denrei/editor > @tiptap/suggestion",
            "@denrei/editor > lucide-react",
            "@denrei/editor > marked",
        ],
    },
}))
