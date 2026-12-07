import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createMemoryHistory, createRouter, type RouterHistory, RouterProvider } from "@tanstack/react-router"
import { useState } from "react"
import { expect, fn, waitFor } from "storybook/test"
import { type AuthAdapter, sessionAdapter } from "@/auth/adapter"
import { type AppConfig, type CurrentUser, configQuery, meQueryKey } from "@/auth/queries"
import { RouteError, RouteNotFound } from "@/router"
import { routeTree } from "@/routeTree.gen"
import { sampleConfigs } from "./sample-data"

const SETTLE_TIMEOUT_MS = 5000

export const screen = { bare: true, docs: { story: { inline: false, iframeHeight: "600px" } } }

type AppAtProps = {
    to: string
    params?: Record<string, string>
    search?: Record<string, string>
    historyRef?: { current?: RouterHistory }
    config?: AppConfig
    auth?: AuthAdapter
    user: CurrentUser | null | undefined
}

export function AppAt({
    to,
    params,
    search,
    historyRef,
    config = sampleConfigs.password,
    auth = sessionAdapter,
    user,
}: AppAtProps) {
    const [{ queryClient, router }] = useState(() => {
        const queryClient = new QueryClient()
        queryClient.setQueryData(configQuery.queryKey, config)
        if (user !== undefined) queryClient.setQueryData(meQueryKey, user)

        const path = Object.entries(params ?? {}).reduce(
            (pattern, [name, value]) => pattern.replace(`$${name}`, encodeURIComponent(value)),
            to,
        )
        const href = search ? `${path}?${new URLSearchParams(search)}` : path
        const history = createMemoryHistory({ initialEntries: [href] })
        if (historyRef) historyRef.current = history
        const router = createRouter({
            routeTree,
            history,
            context: { queryClient, auth },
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

export async function settled({ canvasElement }: { canvasElement: HTMLElement }): Promise<void> {
    await waitFor(
        () => {
            const main = canvasElement.ownerDocument.querySelector("main")
            expect(main?.childElementCount).toBeGreaterThan(0)
        },
        { timeout: SETTLE_TIMEOUT_MS },
    )
}

export const clerkSession: AuthAdapter = { getToken: async () => "sample-token", signOut: fn(async () => undefined) }
