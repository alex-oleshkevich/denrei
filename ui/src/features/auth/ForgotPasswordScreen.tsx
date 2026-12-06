import { useApiForm } from "@denrei/kit/components/app/form"
import { Link } from "@tanstack/react-router"
import { useState } from "react"
import { AuthLayout } from "@/layouts/AuthLayout"
import { LINK_CLASS } from "./link-class"

type ForgotPasswordScreenProps = {
    onSubmit: (email: string) => Promise<unknown>
}

export function ForgotPasswordScreen({ onSubmit }: ForgotPasswordScreenProps) {
    const [sent, setSent] = useState(false)
    const form = useApiForm({
        defaultValues: { email: "" },
        submit: async ({ email }) => {
            await onSubmit(email)
            setSent(true)
        },
    })

    return (
        <AuthLayout
            title="Reset your password"
            description={sent ? undefined : "We will email you a link to choose a new one."}
            footer={
                <Link to="/sign-in" className={LINK_CLASS}>
                    Log in
                </Link>
            }
        >
            {sent ? (
                // The server answers the same whether or not the address has an account, so this says "if".
                <p role="status">If that address has an account, a reset link is on its way.</p>
            ) : (
                <form.AppForm>
                    <form.Form>
                        <form.AppField name="email">
                            {(field) => <field.TextField label="Email" type="email" autoComplete="email" autoFocus />}
                        </form.AppField>
                        <form.SubmitButton>Send reset link</form.SubmitButton>
                    </form.Form>
                </form.AppForm>
            )}
        </AuthLayout>
    )
}
