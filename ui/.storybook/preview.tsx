import addonA11y from "@storybook/addon-a11y"
import { definePreview } from "@storybook/react-vite"
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router"
import { type FunctionComponent, useEffectEvent, useLayoutEffect, useState } from "react"
import "../src/index.css"
import { type ThemeMode, ThemeProvider, useTheme } from "../src/theme"

type ThemeSyncProps = { mode: ThemeMode }

function ThemeSync({ mode }: ThemeSyncProps) {
    const { setTheme } = useTheme()
    // An effect event, so choosing a theme inside a story is not reverted.
    const syncTheme = useEffectEvent((next: ThemeMode) => setTheme(next))
    useLayoutEffect(() => syncTheme(mode), [mode])
    return null
}

type StoryRouterProps = { Story: FunctionComponent }

function StoryRouter({ Story }: StoryRouterProps) {
    const [router] = useState(() =>
        createRouter({
            routeTree: createRootRoute({ component: Story }),
            history: createMemoryHistory({ initialEntries: ["/"] }),
        }),
    )
    return <RouterProvider router={router} />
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
        (Story, context) => (
            <ThemeProvider defaultTheme={context.globals.theme === "dark" ? "dark" : "light"}>
                <ThemeSync mode={context.globals.theme === "dark" ? "dark" : "light"} />
                <div
                    className={`@container/panel min-h-svh bg-panel text-fg-primary ${context.parameters.bare ? "" : "p-card"}`}
                >
                    <StoryRouter Story={Story} />
                </div>
            </ThemeProvider>
        ),
    ],
    parameters: {
        layout: "fullscreen",
        options: {
            storySort: {
                order: [
                    "Components",
                    ["Primitives", "Forms", "Data display", "Overlays", "Feedback", "Layout"],
                    "Views",
                    "Dialogs",
                    "Screens",
                ],
            },
        },
        a11y: {
            test: "error",
            // Base UI's focus guards are aria-hidden spans with tabindex=0 by design (they redirect focus).
            context: { exclude: ["[data-base-ui-focus-guard]"] },
        },
    },
})
