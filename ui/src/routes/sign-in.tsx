import { createFileRoute, useRouter } from "@tanstack/react-router"
import { lazy, Suspense } from "react"
import { requireGuest, safeRedirect } from "@/auth/guards"
import { useSignIn } from "@/auth/mutations"
import { SignInScreen } from "@/features/auth"

// Clerk draws its own form, in a chunk that other modes never download.
const ClerkSignIn = lazy(() => import("@/auth/clerk-pages").then((page) => ({ default: page.ClerkSignIn })))

export const Route = createFileRoute("/sign-in")({
    validateSearch: (search): { redirect?: string } => ({ redirect: safeRedirect(search.redirect) }),
    beforeLoad: ({ context }) => requireGuest(context, context.config),
    component: SignInRoute,
})

function SignInRoute() {
    const { config } = Route.useRouteContext()
    const { redirect } = Route.useSearch()
    const router = useRouter()
    const signIn = useSignIn()

    if (config.auth_mode === "clerk") {
        return (
            <Suspense fallback={null}>
                <ClerkSignIn />
            </Suspense>
        )
    }
    return (
        <SignInScreen
            signupOpen={config.signup_open}
            onSubmit={async (credentials) => {
                await signIn.mutateAsync(credentials)
                router.history.push(redirect ?? "/")
            }}
        />
    )
}
