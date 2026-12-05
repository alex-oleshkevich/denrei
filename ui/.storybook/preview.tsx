import addonA11y from "@storybook/addon-a11y"
import addonDocs from "@storybook/addon-docs"
import addonThemes, { withThemeFromJSXProvider } from "@storybook/addon-themes"
import { definePreview } from "@storybook/react-vite"
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router"
import addonMsw from "msw-storybook-addon"
import { type FunctionComponent, type ReactNode, useState } from "react"
import addonPseudoStates from "storybook-addon-pseudo-states"
import "../src/index.css"
import { THEME_STORAGE_KEY, type ThemeMode, ThemeProvider } from "../src/theme"

type StoryThemeProviderProps = { theme: { mode: ThemeMode }; children: ReactNode }

function StoryThemeProvider({ theme, children }: StoryThemeProviderProps) {
    localStorage.setItem(THEME_STORAGE_KEY, theme.mode)
    return (
        <ThemeProvider key={theme.mode} defaultTheme={theme.mode}>
            {children}
        </ThemeProvider>
    )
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
    addons: [addonA11y(), addonDocs(), addonThemes(), addonPseudoStates(), addonMsw()],
    decorators: [
        (Story, context) => (
            <div
                className={`@container/panel min-h-svh bg-panel text-fg-primary ${context.parameters.bare ? "" : "p-card"}`}
            >
                <StoryRouter Story={Story} />
            </div>
        ),
        withThemeFromJSXProvider({
            themes: { light: { mode: "light" }, dark: { mode: "dark" } },
            defaultTheme: "light",
            Provider: StoryThemeProvider,
        }),
    ],
    parameters: {
        layout: "fullscreen",
        options: {
            storySort: {
                order: [
                    "Introduction",
                    "Primitives",
                    ["Overview"],
                    "Layout",
                    ["Overview"],
                    "Components",
                    ["Overview"],
                    "Blocks",
                    ["Overview"],
                    "Pages",
                    ["Overview"],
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
