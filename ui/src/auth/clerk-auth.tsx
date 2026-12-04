import { ClerkProvider, useAuth } from "@clerk/react"
import { type ReactNode, useMemo } from "react"
import { type AuthAdapter, AuthAdapterContext } from "./adapter"

type ClerkAuthProps = { publishableKey: string; children: ReactNode }

/** Default export: it is the lazy chunk's entry. Clerk's own session proves identity; our DB holds the rest. */
export default function ClerkAuth({ publishableKey, children }: ClerkAuthProps) {
    return (
        <ClerkProvider publishableKey={publishableKey}>
            <ClerkBridge>{children}</ClerkBridge>
        </ClerkProvider>
    )
}

type ClerkBridgeProps = { children: ReactNode }

function ClerkBridge({ children }: ClerkBridgeProps) {
    const { isLoaded, getToken, signOut } = useAuth()
    const adapter = useMemo<AuthAdapter>(() => ({ getToken, signOut }), [getToken, signOut])

    // The first /api/me must already carry the token, so nothing renders until Clerk has loaded.
    if (!isLoaded) return null
    return <AuthAdapterContext value={adapter}>{children}</AuthAdapterContext>
}
