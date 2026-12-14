import { createFileRoute } from "@tanstack/react-router"
import { requireGuest } from "@/auth/guards"
import { useForgotPassword } from "@/auth/mutations"
import { ForgotPasswordScreen } from "@/features/auth"

export const Route = createFileRoute("/forgot-password")({
    staticData: { title: "Forgot password" },
    beforeLoad: ({ context }) => requireGuest(context, context.config),
    component: ForgotPasswordRoute,
})

function ForgotPasswordRoute() {
    const forgotPassword = useForgotPassword()
    return <ForgotPasswordScreen onSubmit={forgotPassword.mutateAsync} />
}
