import { Pill } from "@denrei/kit/components/app/pills"
import { Toaster } from "@denrei/kit/components/ui/toast"
import type { QueryClient } from "@tanstack/react-query"
import { createRootRouteWithContext, Outlet, useMatches } from "@tanstack/react-router"
import { WifiOff } from "lucide-react"
import type { AuthAdapter } from "@/auth/adapter"
import { loadConfig } from "@/auth/guards"
import { useLiveSync } from "@/layouts/use-live-sync"
import { DocumentTitle } from "@/lib/document-title"
import { OverlayHost } from "@/overlays/OverlayHost"

declare module "@tanstack/react-router" {
    interface StaticDataRouteOption {
        title?: string
    }
}

export type RouterContext = { queryClient: QueryClient; auth: AuthAdapter }

export const Route = createRootRouteWithContext<RouterContext>()({
    beforeLoad: async ({ context }) => ({ config: await loadConfig(context.queryClient) }),
    component: RootLayout,
})

function RootLayout() {
    const title = useMatches({ select: (matches) => matches.at(-1)?.staticData.title })
    return (
        <Toaster>
            {title && <DocumentTitle parts={[title]} />}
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
