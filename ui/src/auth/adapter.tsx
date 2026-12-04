import { useQuery } from "@tanstack/react-query"
import { createContext, lazy, type ReactNode, Suspense, use } from "react"
import { Button } from "@/components/ui/button"
import { api, type TokenGetter } from "@/lib/api"
import { configQuery } from "./queries"

/** How the SPA proves who is signed in and ends the session (docs/spec/auth-modes.md §5). */
export type AuthAdapter = {
    /** The bearer token for the API; `null` when the session cookie is the proof. */
    getToken: TokenGetter
    signOut: () => Promise<void>
}

/** None and password modes: the server's session cookie is the proof. None mode shows no sign-out. */
export const sessionAdapter: AuthAdapter = {
    getToken: async () => null,
    signOut: () => api<void>("POST", "/api/logout"),
}

export const AuthAdapterContext = createContext<AuthAdapter>(sessionAdapter)

export function useAuthAdapter(): AuthAdapter {
    return use(AuthAdapterContext)
}

// Clerk's SDK is large: it loads only when the server runs in clerk mode.
const ClerkAuth = lazy(() => import("./clerk-auth"))

/** Reads /api/config, then provides the mode's adapter; nothing renders until the mode is known. */
export function AuthProvider({ children }: { children: ReactNode }) {
    const { data: config, isError, refetch } = useQuery(configQuery)

    if (isError) {
        return (
            <main className="grid min-h-svh place-items-center gap-3 p-card text-center">
                <p role="alert">The server did not answer.</p>
                <Button onClick={() => refetch()}>Try again</Button>
            </main>
        )
    }
    if (!config) return null

    if (config.auth_mode === "clerk" && config.clerk_publishable_key) {
        return (
            <Suspense fallback={null}>
                <ClerkAuth publishableKey={config.clerk_publishable_key}>{children}</ClerkAuth>
            </Suspense>
        )
    }
    return <AuthAdapterContext value={sessionAdapter}>{children}</AuthAdapterContext>
}
