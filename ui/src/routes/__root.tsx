import type { QueryClient } from "@tanstack/react-query"
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router"
import type { AuthAdapter } from "@/auth/adapter"
import { loadConfig } from "@/auth/guards"

export type RouterContext = { queryClient: QueryClient; auth: AuthAdapter }

export const Route = createRootRouteWithContext<RouterContext>()({
    beforeLoad: async ({ context }) => ({ config: await loadConfig(context.queryClient) }),
    component: Outlet,
})
