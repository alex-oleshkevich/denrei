import { createFileRoute, useRouter } from "@tanstack/react-router"
import { requireGuest } from "@/auth/guards"
import { useResetPassword } from "@/auth/mutations"
import { ResetPasswordScreen } from "@/features/auth"

const MAX_EMAIL_LENGTH = 254

// The link in the email: /reset-password/<token>?email=<email>. Both come from outside, so the email is capped.
export const Route = createFileRoute("/reset-password/$token")({
    validateSearch: (search): { email: string } => ({
        email: typeof search.email === "string" ? search.email.slice(0, MAX_EMAIL_LENGTH) : "",
    }),
    beforeLoad: ({ context }) => requireGuest(context, context.config),
    component: ResetPasswordRoute,
})

function ResetPasswordRoute() {
    const { token } = Route.useParams()
    const { email } = Route.useSearch()
    const router = useRouter()
    const resetPassword = useResetPassword()

    return (
        <ResetPasswordScreen
            email={email}
            onSubmit={async (values) => {
                await resetPassword.mutateAsync({ ...values, token })
                router.history.push("/")
            }}
        />
    )
}
