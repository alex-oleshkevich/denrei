import { Link } from "@tanstack/react-router"
import { useApiForm } from "@/components/app/form"
import { AuthLayout } from "@/layouts/AuthLayout"
import { LINK_CLASS } from "./link-class"

type SignInScreenProps = {
    onSubmit: (values: { email: string; password: string }) => Promise<unknown>
    /** `AUTH_SIGNUP=closed` hides the way to sign up. */
    signupOpen: boolean
}

export function SignInScreen({ onSubmit, signupOpen }: SignInScreenProps) {
    const form = useApiForm({ defaultValues: { email: "", password: "" }, submit: onSubmit })

    return (
        <AuthLayout
            title="Log in to Denrei"
            footer={
                signupOpen && (
                    <span>
                        New to Denrei?{" "}
                        <Link to="/sign-up" className={LINK_CLASS}>
                            Sign up
                        </Link>
                    </span>
                )
            }
        >
            <form.AppForm>
                <form.Form>
                    <form.AppField name="email">
                        {(field) => (
                            <field.TextField
                                label="Email"
                                type="email"
                                autoComplete="email"
                                placeholder="you@company.com"
                                autoFocus
                            />
                        )}
                    </form.AppField>
                    <form.AppField name="password">
                        {(field) => (
                            <field.TextField label="Password" type="password" autoComplete="current-password" />
                        )}
                    </form.AppField>
                    <Link to="/forgot-password" className={`${LINK_CLASS} self-end text-meta`}>
                        Forgot password?
                    </Link>
                    <form.SubmitButton>Sign in</form.SubmitButton>
                </form.Form>
            </form.AppForm>
        </AuthLayout>
    )
}
