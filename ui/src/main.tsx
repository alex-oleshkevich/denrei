import { AppShellSkeleton } from "@denrei/kit/components/app/app-shell-skeleton"
import { focusManager, QueryClientProvider } from "@tanstack/react-query"
import { RouterProvider, useRouterState } from "@tanstack/react-router"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { AuthProvider, useAuthAdapter } from "./auth/adapter"
import "./index.css"
import { ThemeProvider } from "@denrei/kit/theme"
import { whenIdle } from "./lib/lazy-part"
import { queryClient, setOnSessionEnded } from "./lib/query-client"
import { followLaunches } from "./pwa/launch"
import { offerUpdates } from "./pwa/offer-updates"
import { registerServiceWorker } from "./pwa/register"
import { router } from "./router"

// Guards run on navigation only: rerun them on a 401 and on tab focus to notice an ended session.
setOnSessionEnded(() => void router.invalidate())
focusManager.subscribe((focused) => {
    if (focused) void router.invalidate()
})
// Sign-out leaves by a full page load, so Back restores the old document from the back/forward cache, frozen mid-navigation and still showing the signed-out user's data.
window.addEventListener("pageshow", (event) => {
    if (event.persisted) location.reload()
})

followLaunches((href) => router.history.push(href))

if (import.meta.env.PROD) {
    // The worker downloads the code of every screen, so it waits for the first one.
    const stopWaiting = router.subscribe("onRendered", () => {
        stopWaiting()
        whenIdle(registerServiceWorker)
    })
    offerUpdates(new URL(import.meta.url).pathname)
}

// The code of the opened screen loads while the session check still waits for the server.
const [openedRoutes] = router.getMatchedRoutes(location.pathname)
for (const route of openedRoutes) void router.loadRouteChunk(route)

function App() {
    const isFirstScreenReady = useRouterState({ router, select: (state) => state.matches.length > 0 })
    return (
        <>
            {!isFirstScreenReady && <AppShellSkeleton />}
            <RouterProvider router={router} context={{ auth: useAuthAdapter() }} />
        </>
    )
}

const root = document.getElementById("root")
if (!root) throw new Error("index.html has no #root element")

// iOS Safari applies :active only under a touchstart listener.
document.addEventListener("touchstart", () => {}, { passive: true })

createRoot(root).render(
    <StrictMode>
        <ThemeProvider>
            <QueryClientProvider client={queryClient}>
                <AuthProvider>
                    <App />
                </AuthProvider>
            </QueryClientProvider>
        </ThemeProvider>
    </StrictMode>,
)
