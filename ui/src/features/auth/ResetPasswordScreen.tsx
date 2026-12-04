import { useApiForm } from "@/components/app/form"
import { AuthLayout } from "@/layouts/AuthLayout"

type ResetPasswordScreenProps = {
    /** From the link in the email (`?email=`). */
    email: string
    onSubmit: (values: { email: string; password: string; password_confirmation: string }) => Promise<unknown>
}

export function ResetPasswordScreen({ email, onSubmit }: ResetPasswordScreenProps) {
    const form = useApiForm({ defaultValues: { email, password: "", password_confirmation: "" }, submit: onSubmit })

    return (
        <AuthLayout title="Choose a new password">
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
