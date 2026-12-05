import { createFileRoute, redirect, useRouter } from "@tanstack/react-router"
import { lazy, Suspense } from "react"
import { requireGuest, safeRedirect } from "@/auth/guards"
import { useSignUp } from "@/auth/mutations"
import { SignUpScreen } from "@/features/auth"

const ClerkSignUp = lazy(() => import("@/auth/clerk-pages").then((page) => ({ default: page.ClerkSignUp })))

export const Route = createFileRoute("/sign-up")({
    validateSearch: (search): { redirect?: string } => ({ redirect: safeRedirect(search.redirect) }),
    beforeLoad: async ({ context }) => {
        await requireGuest(context, context.config)
        if (!context.config.signup_open) throw redirect({ to: "/sign-in", search: {} })
    },
    component: SignUpRoute,
})

function SignUpRoute() {
    const { config } = Route.useRouteContext()
    const { redirect } = Route.useSearch()
    const router = useRouter()
    const signUp = useSignUp()

    if (config.auth_mode === "clerk") {
        return (
            <Suspense fallback={null}>
                <ClerkSignUp redirect={redirect} />
            </Suspense>
        )
    }
    return (
        <SignUpScreen
            onSubmit={async (account) => {
                await signUp.mutateAsync(account)
                router.history.push(redirect ?? "/")
            }}
        />
    )
}
