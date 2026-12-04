// Storybook helpers for whole-page stories (`Pages/<Area>/<Screen>`): the app's real route tree on a memory history,
// with the query cache seeded from the sample data. Only story files import this module.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router"
import { useState } from "react"
import { expect, waitFor } from "storybook/test"
import { sessionAdapter } from "@/auth/adapter"
import { type AppConfig, type CurrentUser, configQuery, meQueryKey } from "@/auth/queries"
import { RouteError, RouteNotFound } from "@/router"
import { routeTree } from "@/routeTree.gen"
import { sampleConfigs } from "./sample-data"

const SETTLE_TIMEOUT_MS = 5000

/** Story parameters for a page: no preview inset (the page brings its own surface) and a tall docs iframe. */
export const screen = { bare: true, docs: { story: { inline: false, iframeHeight: 600 } } }

type AppAtProps = {
    /** A route's `to` (`Route.to`), or any URL path for a page that does not exist. */
    to: string
    params?: Record<string, string>
    search?: Record<string, string>
    config?: AppConfig
    /** The /api/me answer: a user, or `null` for no session. */
    user: CurrentUser | null
}

/** The app at one URL, running its guards and loaders against the seeded cache, like `main.tsx` does. */
export function AppAt({ to, params, search, config = sampleConfigs.password, user }: AppAtProps) {
    const [{ queryClient, router }] = useState(() => {
        const queryClient = new QueryClient()
        queryClient.setQueryData(configQuery.queryKey, config)
        queryClient.setQueryData(meQueryKey, user)

        // `to` is a route pattern (`/$workspace/inbox`): fill in its params, then add the query string.
        const path = Object.entries(params ?? {}).reduce(
            (pattern, [name, value]) => pattern.replace(`$${name}`, encodeURIComponent(value)),
            to,
        )
        const href = search ? `${path}?${new URLSearchParams(search)}` : path
        const router = createRouter({
            routeTree,
            history: createMemoryHistory({ initialEntries: [href] }),
            context: { queryClient, auth: sessionAdapter },
            defaultErrorComponent: RouteError,
            defaultNotFoundComponent: RouteNotFound,
        })
        return { queryClient, router }
    })

    return (
        <QueryClientProvider client={queryClient}>
            <RouterProvider router={router} />
        </QueryClientProvider>
    )
}

/** Waits until a shell page rendered its content, so axe checks the page and not an empty panel. */
export async function settled({ canvasElement }: { canvasElement: HTMLElement }): Promise<void> {
    await waitFor(
        () => {
            const main = canvasElement.ownerDocument.querySelector("main")
            expect(main?.childElementCount).toBeGreaterThan(0)
        },
        { timeout: SETTLE_TIMEOUT_MS },
    )
}
