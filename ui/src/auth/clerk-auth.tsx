import { ClerkProvider, useAuth } from "@clerk/react"
import { AppShellSkeleton } from "@denrei/kit/components/app/app-shell-skeleton"
import { useQueryClient } from "@tanstack/react-query"
import { type ReactNode, useEffect, useMemo, useRef } from "react"
import { type AuthAdapter, AuthAdapterContext } from "./adapter"
import { clearCachedData } from "./clear-cached-data"
import { userSwitched } from "./user-switch"

type ClerkAuthProps = { publishableKey: string; children: ReactNode }

export default function ClerkAuth({ publishableKey, children }: ClerkAuthProps) {
    return (
        <ClerkProvider publishableKey={publishableKey}>
            <ClerkBridge>{children}</ClerkBridge>
        </ClerkProvider>
    )
}

type ClerkBridgeProps = { children: ReactNode }

function ClerkBridge({ children }: ClerkBridgeProps) {
    const { isLoaded, userId, getToken, signOut } = useAuth()
    const queryClient = useQueryClient()
    const previousUserId = useRef<string | null>(null)
    const adapter = useMemo<AuthAdapter>(() => ({ getToken, signOut }), [getToken, signOut])

    useEffect(() => {
        if (!isLoaded) return
        const previous = previousUserId.current
        previousUserId.current = userId ?? null
        if (userSwitched(previous, userId)) void clearCachedData(queryClient).then(() => window.location.reload())
    }, [isLoaded, userId, queryClient])

    // The first /api/me must already carry the token, so nothing renders until Clerk has loaded.
    if (!isLoaded) return <AppShellSkeleton />
    return <AuthAdapterContext value={adapter}>{children}</AuthAdapterContext>
}
