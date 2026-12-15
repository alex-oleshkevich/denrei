import { AppShellSkeleton } from "@denrei/kit/components/app/app-shell-skeleton"
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router"
import { lazy, Suspense } from "react"
import { requireGuest, safeRedirect } from "@/auth/guards"
import { useSignUp } from "@/auth/mutations"
import { SignUpScreen } from "@/features/auth"

const ClerkSignUp = lazy(() => import("@/auth/clerk-pages").then((page) => ({ default: page.ClerkSignUp })))

export const Route = createFileRoute("/sign-up")({
    staticData: { title: "Sign up" },
    validateSearch: (search): { redirect?: string } => ({ redirect: safeRedirect(search.redirect) }),
    beforeLoad: async ({ context, search }) => {
        await requireGuest(context, context.config, search.redirect)
        if (!context.config.signup_open) throw redirect({ to: "/sign-in", search: { redirect: search.redirect } })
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
            <Suspense fallback={<AppShellSkeleton />}>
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
