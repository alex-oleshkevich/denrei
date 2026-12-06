import { Button } from "@denrei/kit/components/ui/button"
import { useQuery } from "@tanstack/react-query"
import { createContext, lazy, type ReactNode, Suspense, use } from "react"
import { api, type TokenGetter } from "@/lib/api"
import { configQuery } from "./queries"

export type AuthAdapter = {
    getToken: TokenGetter
    signOut: () => Promise<void>
}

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
