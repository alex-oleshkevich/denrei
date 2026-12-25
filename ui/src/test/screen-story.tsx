import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
    createMemoryHistory,
    createRootRoute,
    createRouter,
    type RouterHistory,
    RouterProvider,
} from "@tanstack/react-router"
import { type ReactNode, useState } from "react"
import { expect, fn, waitFor } from "storybook/test"
import { type AuthAdapter, sessionAdapter } from "@/auth/adapter"
import { type AppConfig, type CurrentUser, configQuery, meQueryKey } from "@/auth/queries"
import { PanelLayout } from "@/layouts/PanelLayout"
import { ShellDrawerProvider } from "@/layouts/shell-drawer"
import { mutationDefaults } from "@/lib/query-client"
import { RouteError, RouteNotFound } from "@/router"
import { routeTree } from "@/routeTree.gen"
import { sampleConfigs } from "./sample-data"

const SETTLE_TIMEOUT_MS = 5000
const CURRENT_CRUMB_MIN_WIDTH_PX = 16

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
        const queryClient = new QueryClient({ defaultOptions: { ...mutationDefaults, queries: { retry: false } } })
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

export type ScreenAtProps = { path: string; historyRef?: { current?: RouterHistory }; children: ReactNode }

export function ScreenAt({ path, historyRef, children }: ScreenAtProps) {
    const [{ queryClient, router }] = useState(() => {
        const queryClient = new QueryClient({ defaultOptions: { ...mutationDefaults, queries: { retry: false } } })
        const history = createMemoryHistory({ initialEntries: [path] })
        if (historyRef) historyRef.current = history
        const router = createRouter({
            routeTree: createRootRoute({
                beforeLoad: () => ({ config: sampleConfigs.password }),
                component: () => <PanelFrame>{children}</PanelFrame>,
            }),
            history,
        })
        return { queryClient, router }
    })

    return (
        <QueryClientProvider client={queryClient}>
            <RouterProvider router={router} />
        </QueryClientProvider>
    )
}

export function PanelFrame({ children }: { children: ReactNode }) {
    return (
        <ShellDrawerProvider drawer={null}>
            <main className="flex h-svh flex-col">
                <PanelLayout>{children}</PanelLayout>
            </main>
        </ShellDrawerProvider>
    )
}

export async function settled({ canvasElement }: { canvasElement: HTMLElement }): Promise<void> {
    await waitFor(
        () => {
            const main = canvasElement.ownerDocument.querySelector("main")
            expect(main?.childElementCount).toBeGreaterThan(0)
            if (!main?.classList.contains("bg-settings-panel")) expect(main?.querySelectorAll("header")).toHaveLength(1)
        },
        { timeout: SETTLE_TIMEOUT_MS },
    )
}

export async function expectCurrentCrumbVisible({ canvasElement }: { canvasElement: HTMLElement }): Promise<void> {
    const nav = canvasElement.ownerDocument.querySelector("nav[aria-label=Breadcrumb]") as HTMLElement
    await waitFor(() => {
        const current = nav.querySelector("li:last-child [aria-current=page]") as HTMLElement
        const { top, width } = current.getBoundingClientRect()
        expect(width).toBeGreaterThan(CURRENT_CRUMB_MIN_WIDTH_PX)
        expect(top).toBeLessThan(nav.getBoundingClientRect().bottom)
    })
}

export const clerkSession: AuthAdapter = { getToken: async () => "sample-token", signOut: fn(async () => undefined) }
