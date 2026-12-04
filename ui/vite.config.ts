import { storybookTest } from "@storybook/addon-vitest/vitest-plugin"
import tailwindcss from "@tailwindcss/vite"
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import react from "@vitejs/plugin-react"
import { playwright } from "@vitest/browser-playwright"
import { defineConfig } from "vitest/config"

// The Rust server (`cargo run -- serve`); in dev, Vite forwards the API to it so cookies stay on one origin.
const SERVER_URL = "http://127.0.0.1:8040"

const browser = { enabled: true, provider: playwright(), headless: true, instances: [{ browser: "chromium" as const }] }

export default defineConfig(({ command }) => ({
    // The binary serves the built assets under /vendor/app/ and index.html for every page path; the dev server
    // serves both from the root.
    base: command === "build" ? "/vendor/app/" : "/",
    plugins: [tanstackRouter({ target: "react", autoCodeSplitting: true }), react(), tailwindcss()],
    server: { proxy: { "/api": SERVER_URL, "/up": SERVER_URL } },
    resolve: {
        alias: { "@": new URL("./src", import.meta.url).pathname },
    },
    test: {
        projects: [
            {
                // Pure logic and the guard tests that read the source tree: no DOM. `css: true` because Vitest
                // otherwise stubs CSS imports, and the typography guard reads index.css as `?raw`.
                extends: true,
                test: { name: "unit", include: ["src/**/*.test.ts"], environment: "node", css: true },
            },
            {
                // Every story renders in Chromium and runs its play function and axe checks. Perf stories are
                // timing tests: they run alone and on production React in the `perf` project.
                extends: true,
                plugins: [storybookTest({ tags: { exclude: ["perf"] } })],
                test: { name: "storybook", browser },
            },
            {
                // `just ui-perf`: one story at a time, so parallel tests cannot disturb the timings.
                extends: true,
                // Its own dependency cache: Vite would otherwise reuse the development React of the other projects.
                cacheDir: "node_modules/.vite-perf",
                plugins: [storybookTest({ tags: { include: ["perf"] } })],
                test: { name: "perf", browser, fileParallelism: false, maxWorkers: 1 },
            },
        ],
    },
}))
