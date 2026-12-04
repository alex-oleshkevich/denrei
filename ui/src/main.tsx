import { focusManager, QueryClientProvider } from "@tanstack/react-query"
import { RouterProvider } from "@tanstack/react-router"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { AuthProvider, useAuthAdapter } from "./auth/adapter"
import "./index.css"
import { queryClient, setOnSessionEnded } from "./lib/query-client"
import { router } from "./router"
import { ThemeProvider } from "./theme"

// Guards run on navigation only, so a session that ended meanwhile goes unnoticed. A 401 from any call, and coming back
// to the tab, run them again: they ask the server only when the cached /api/me is stale.
setOnSessionEnded(() => void router.invalidate())
focusManager.subscribe((focused) => {
    if (focused) void router.invalidate()
})

/** The router gets the adapter as context, so guards can call the API with the mode's proof of identity. */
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
