import { AppShellSkeleton } from "@denrei/kit/components/app/app-shell-skeleton"
import { ErrorState } from "@denrei/kit/components/app/route-states"
import { useQuery } from "@tanstack/react-query"
import { House } from "lucide-react"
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
    const { data: config, isError } = useQuery(configQuery)

    if (isError) {
        return (
            <ErrorState
                fullScreen
                line="The server did not answer"
                onReload={() => window.location.reload()}
                home={<a href="/" />}
                homeLabel="Go home"
                homeIcon={<House />}
            />
        )
    }
    if (!config) return <AppShellSkeleton />

    if (config.auth_mode === "clerk" && config.clerk_publishable_key) {
        return (
            <Suspense fallback={<AppShellSkeleton />}>
                <ClerkAuth publishableKey={config.clerk_publishable_key}>{children}</ClerkAuth>
            </Suspense>
        )
    }
    return <AuthAdapterContext value={sessionAdapter}>{children}</AuthAdapterContext>
}
