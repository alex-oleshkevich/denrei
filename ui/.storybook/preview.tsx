import addonA11y from "@storybook/addon-a11y"
import { definePreview } from "@storybook/react-vite"
import { useLayoutEffect } from "react"
import "../src/index.css"
import { type ThemeMode, ThemeProvider, useTheme } from "../src/theme"

type ThemeSyncProps = { mode: ThemeMode }

/** Keeps the app's theme in step with the toolbar's `theme` global. */
function ThemeSync({ mode }: ThemeSyncProps) {
    const { setTheme } = useTheme()
    useLayoutEffect(() => setTheme(mode), [mode, setTheme])
    return null
}

export default definePreview({
    addons: [addonA11y()],
    globalTypes: {
        theme: {
            description: "Light or dark theme",
            toolbar: {
                title: "Theme",
                icon: "mirror",
                items: [
                    { value: "light", title: "Light" },
                    { value: "dark", title: "Dark" },
                ],
                dynamicTitle: true,
            },
        },
    },
    initialGlobals: { theme: "light" },
    decorators: [
        // Stories render on the app's content panel, which is the container components query (`@container/panel`).
        (Story, context) => (
            <ThemeProvider defaultTheme={context.globals.theme === "dark" ? "dark" : "light"}>
                <ThemeSync mode={context.globals.theme === "dark" ? "dark" : "light"} />
                <div className="@container/panel min-h-svh bg-panel p-card text-fg-primary">
                    <Story />
                </div>
            </ThemeProvider>
        ),
    ],
    parameters: {
        layout: "fullscreen",
        a11y: {
            // An accessibility violation fails the story's test, not just the panel.
            test: "error",
            // Base UI's focus guards are aria-hidden spans with tabindex=0 by design (they redirect focus).
            context: { exclude: ["[data-base-ui-focus-guard]"] },
        },
    },
})
