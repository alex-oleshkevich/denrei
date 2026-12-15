import { AppShellSkeleton } from "@denrei/kit/components/app/app-shell-skeleton"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { lazy, Suspense } from "react"
import { REFUSAL_MESSAGES, type RefusalReason, requireGuest, safeRedirect } from "@/auth/guards"
import { useSignIn } from "@/auth/mutations"
import { SignInScreen } from "@/features/auth"

const ClerkSignIn = lazy(() => import("@/auth/clerk-pages").then((page) => ({ default: page.ClerkSignIn })))

export const Route = createFileRoute("/sign-in")({
    staticData: { title: "Sign in" },
    validateSearch: (search): { redirect?: string; refused?: RefusalReason } => ({
        redirect: safeRedirect(search.redirect),
        refused: search.refused === "closed" || search.refused === "rejected" ? search.refused : undefined,
    }),
    beforeLoad: ({ context, search }) => requireGuest(context, context.config, search.redirect),
    component: SignInRoute,
})

function SignInRoute() {
    const { config } = Route.useRouteContext()
    const { redirect, refused } = Route.useSearch()
    const refusal = refused && REFUSAL_MESSAGES[refused]
    const router = useRouter()
    const signIn = useSignIn()

    if (config.auth_mode === "clerk") {
        return (
            <Suspense fallback={<AppShellSkeleton />}>
                <ClerkSignIn refusal={refusal} redirect={redirect} />
            </Suspense>
        )
    }
    return (
        <SignInScreen
            signupOpen={config.signup_open}
            redirect={redirect}
            refusal={refusal}
            onSubmit={async (credentials) => {
                await signIn.mutateAsync(credentials)
                router.history.push(redirect ?? "/")
            }}
        />
    )
}
