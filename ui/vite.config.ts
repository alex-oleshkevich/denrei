import { storybookTest } from "@storybook/addon-vitest/vitest-plugin"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { playwright } from "@vitest/browser-playwright"
import { defineConfig } from "vitest/config"

export default defineConfig({
    plugins: [react(), tailwindcss()],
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
                // Every story renders in Chromium and runs its play function and axe checks.
                extends: true,
                plugins: [storybookTest()],
                test: {
                    name: "storybook",
                    browser: {
                        enabled: true,
                        provider: playwright(),
                        headless: true,
                        instances: [{ browser: "chromium" }],
                    },
                },
            },
        ],
    },
})
