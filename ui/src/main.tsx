import { focusManager, QueryClientProvider } from "@tanstack/react-query"
import { RouterProvider } from "@tanstack/react-router"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { AuthProvider, useAuthAdapter } from "./auth/adapter"
import "./index.css"
import { ThemeProvider } from "@denrei/kit/theme"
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
    window.addEventListener("load", registerServiceWorker)
    offerUpdates(new URL(import.meta.url).pathname)
}

function App() {
    return <RouterProvider router={router} context={{ auth: useAuthAdapter() }} />
}

const root = document.getElementById("root")
if (!root) throw new Error("index.html has no #root element")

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
