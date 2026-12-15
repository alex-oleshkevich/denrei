import addonA11y from "@storybook/addon-a11y"
import addonDocs from "@storybook/addon-docs"
import addonThemes, { withThemeFromJSXProvider } from "@storybook/addon-themes"
import { definePreview } from "@storybook/react-vite"
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router"
import { HttpResponse, http, ws } from "msw"
import addonMsw from "msw-storybook-addon"
import { type FunctionComponent, type ReactNode, useState } from "react"
import { configure } from "storybook/test"
import addonPseudoStates from "storybook-addon-pseudo-states"
import "../src/index.css"
import { THEME_STORAGE_KEY, type ThemeMode, ThemeProvider } from "@denrei/kit/theme"
import { sampleIssues, sampleLabels, sampleMembers, sampleProjects, sampleStatuses } from "../src/test/sample-data"

const ASYNC_UTIL_TIMEOUT_MS = 5000

configure({ asyncUtilTimeout: ASYNC_UTIL_TIMEOUT_MS })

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

// The kit's reduced-motion rule leaves 1 ms, which is still mid-transition when a play function asserts.
if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const style = document.createElement("style")
    style.textContent =
        "*, *::before, *::after { animation-duration: 0s !important; transition-duration: 0s !important; }"
    document.head.append(style)
}

const liveSync = ws.link("ws://*/api/workspaces/*/ws")

export default definePreview({
    beforeEach({ msw }) {
        msw.use(
            liveSync.addEventListener("connection", ({ client }) =>
                client.send(JSON.stringify({ v: 1, type: "hello", sync_id: 0 })),
            ),
            http.get("/api/workspaces/:slug/projects", () => HttpResponse.json(sampleProjects)),
            http.get("/api/workspaces/:slug/projects/:projectId/issues", () => HttpResponse.json(sampleIssues)),
            http.get("/api/workspaces/:slug/projects/:projectId/epics", () => HttpResponse.json([])),
            http.get("/api/workspaces/:slug/projects/:projectId/statuses", () => HttpResponse.json(sampleStatuses)),
            http.get("/api/workspaces/:slug/projects/:projectId/issues/:issueId/comments", () => HttpResponse.json([])),
            http.get("/api/workspaces/:slug/projects/:projectId/issues/:issueId/activity", () => HttpResponse.json([])),
            http.get("/api/workspaces/:slug/projects/:projectId/issues/:issueId/relations", ({ params }) =>
                HttpResponse.json({ issue_id: params.issueId, relations: [] }),
            ),
            http.get("/api/workspaces/:slug/projects/:projectId/issues/:issueId/criteria", ({ params }) =>
                HttpResponse.json({ issue_id: params.issueId, criteria: [] }),
            ),
            http.get("/api/workspaces/:slug/projects/:projectId/issues/:issueId/mentioned-in", () =>
                HttpResponse.json({ pages: [], issues: [], epics: [] }),
            ),
            http.get("/api/workspaces/:slug/projects/:projectId/issues/:issueId/references", ({ params }) =>
                HttpResponse.json({ issue_id: params.issueId, references: [] }),
            ),
            http.get("/api/workspaces/:slug/pages/:pageId/linked-from", () =>
                HttpResponse.json({ pages: [], issues: [], epics: [] }),
            ),
            http.get("/api/workspaces/:slug/search", () =>
                HttpResponse.json({ issues: [], epics: [], pages: [], sessions: [] }),
            ),
            http.get("/api/workspaces/:slug/favorites", () => HttpResponse.json([])),
            http.get("/api/workspaces/:slug/runners", () => HttpResponse.json([])),
            http.get("/api/workspaces/:slug/labels", () => HttpResponse.json(sampleLabels)),
            http.get("/api/workspaces/:slug/members", () =>
                HttpResponse.json({ members: sampleMembers, invitations: [] }),
            ),
        )
    },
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
        a11y: {
            test: "error",
            // Base UI's focus guards are aria-hidden spans with tabindex=0 by design (they redirect focus).
            context: { exclude: ["[data-base-ui-focus-guard]"] },
        },
    },
})
