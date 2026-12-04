import { Link } from "@tanstack/react-router"
import { useState } from "react"
import { useApiForm } from "@/components/app/form"
import { AuthLayout } from "@/layouts/AuthLayout"
import { ApiError } from "@/lib/api"
import { LINK_CLASS } from "./link-class"

type ResetPasswordScreenProps = {
    /** From the link in the email (`?email=`). */
    email: string
    onSubmit: (values: { email: string; password: string; password_confirmation: string }) => Promise<unknown>
}

export function ResetPasswordScreen({ email, onSubmit }: ResetPasswordScreenProps) {
    const [linkFailed, setLinkFailed] = useState(false)
    const form = useApiForm({
        defaultValues: { email, password: "", password_confirmation: "" },
        submit: async (values) => {
            try {
                await onSubmit(values)
            } catch (error) {
                // The server blames the token on the email field, which is read-only here: show it above the button.
                if (error instanceof ApiError && error.fields.email) {
                    setLinkFailed(true)
                    throw new ApiError(error.status, error.fields.email)
                }
                throw error
            }
        },
    })

    return (
        <AuthLayout
            title="Choose a new password"
            footer={
                linkFailed && (
                    <Link to="/forgot-password" className={LINK_CLASS}>
                        Request a new link
                    </Link>
                )
            }
        >
            <form.AppForm>
                <form.Form>
                    <form.AppField name="email">
                        {(field) => <field.TextField label="Email" type="email" autoComplete="email" />}
                    </form.AppField>
                    <form.AppField name="password">
                        {(field) => (
                            <field.TextField
                                label="New password"
                                type="password"
                                autoComplete="new-password"
                                autoFocus
                            />
                        )}
                    </form.AppField>
                    <form.AppField name="password_confirmation">
                        {(field) => (
                            <field.TextField label="Confirm new password" type="password" autoComplete="new-password" />
                        )}
                    </form.AppField>
                    <form.SubmitButton>Reset password</form.SubmitButton>
                </form.Form>
            </form.AppForm>
        </AuthLayout>
    )
}
