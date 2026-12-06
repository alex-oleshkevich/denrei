import type { QueryClient } from "@tanstack/react-query"
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router"
import { WifiOff } from "lucide-react"
import type { AuthAdapter } from "@/auth/adapter"
import { loadConfig } from "@/auth/guards"
import { Pill } from "@/components/app/pills"
import { Toaster } from "@/components/ui/toast"
import { useLiveSync } from "@/layouts/use-live-sync"
import { OverlayHost } from "@/overlays/OverlayHost"

export type RouterContext = { queryClient: QueryClient; auth: AuthAdapter }

export const Route = createRootRouteWithContext<RouterContext>()({
    beforeLoad: async ({ context }) => ({ config: await loadConfig(context.queryClient) }),
    component: RootLayout,
})

function RootLayout() {
    return (
        <Toaster>
            <LiveStatus />
            <Outlet />
            <OverlayHost />
        </Toaster>
    )
}

function LiveStatus() {
    const offline = useLiveSync()
    if (!offline) return null
    return (
        <div className="fixed bottom-3 left-3 z-40">
            <Pill role="status" className="w-fit bg-panel" icon={<WifiOff />}>
                Offline
            </Pill>
        </div>
    )
}
