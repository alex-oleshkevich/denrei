import { availableParallelism } from "node:os"
import { storybookTest } from "@storybook/addon-vitest/vitest-plugin"
import tailwindcss from "@tailwindcss/vite"
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import react from "@vitejs/plugin-react"
import { playwright } from "@vitest/browser-playwright"
import { defineConfig } from "vitest/config"

const SERVER_URL = "http://127.0.0.1:8040"
const STORYBOOK_MAX_WORKERS = Math.min(4, Math.max(1, Math.floor(availableParallelism() / 2)))
const PERF_STORY_TIMEOUT_MS = 90_000

const browser = { enabled: true, provider: playwright(), headless: true, instances: [{ browser: "chromium" as const }] }

export default defineConfig(({ command }) => ({
    base: command === "build" ? "/vendor/app/" : "/",
    plugins: [tanstackRouter({ target: "react", autoCodeSplitting: true }), react(), tailwindcss()],
    // `changeOrigin: false` keeps the browser's Host, which the server checks against APP_URL.
    server: {
        proxy: {
            "/api": { target: SERVER_URL, changeOrigin: false },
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
    // The editor loads lazily, so without this Vite finds its packages mid-run and reloads the test page.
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
    test: {
        projects: [
            {
                // `css: true` because Vitest otherwise stubs CSS imports, and the typography guard reads index.css as `?raw`.
                extends: true,
                test: {
                    name: "unit",
                    include: [
                        "src/**/*.test.ts",
                        "../packages/kit/src/**/*.test.ts",
                        "../packages/denrei-editor/src/**/*.test.ts",
                    ],
                    environment: "node",
                    css: true,
                },
            },
            {
                extends: true,
                plugins: [storybookTest({ tags: { exclude: ["perf"] } })],
                test: {
                    name: "storybook",
                    browser: { ...browser, provider: playwright({ contextOptions: { reducedMotion: "reduce" } }) },
                    maxWorkers: STORYBOOK_MAX_WORKERS,
                    sequence: { groupOrder: 1 },
                },
            },
            {
                extends: true,
                // Its own dependency cache: Vite would otherwise reuse the development React of the other projects.
                cacheDir: "node_modules/.vite-perf",
                plugins: [storybookTest({ tags: { include: ["perf"] } })],
                test: {
                    name: "perf",
                    browser,
                    testTimeout: PERF_STORY_TIMEOUT_MS,
                    fileParallelism: false,
                    maxWorkers: 1,
                },
            },
        ],
    },
}))
