import { useApiForm } from "@denrei/kit/components/app/form"
import { Link } from "@tanstack/react-router"
import { AuthLayout } from "@/layouts/AuthLayout"
import { LINK_CLASS } from "./link-class"

type SignUpScreenProps = {
    onSubmit: (values: { name: string; email: string; password: string }) => Promise<unknown>
}

export function SignUpScreen({ onSubmit }: SignUpScreenProps) {
    const form = useApiForm({ defaultValues: { name: "", email: "", password: "" }, submit: onSubmit })

    return (
        <AuthLayout
            title="Create your account"
            footer={
                <span>
                    Already have a workspace?{" "}
                    <Link to="/sign-in" className={LINK_CLASS}>
                        Log in
                    </Link>
                </span>
            }
        >
            <form.AppForm>
                <form.Form>
                    <form.AppField name="name">
                        {(field) => (
                            <field.TextField label="Name" autoComplete="name" autoCapitalize="words" autoFocus />
                        )}
                    </form.AppField>
                    <form.AppField name="email">
                        {(field) => <field.TextField label="Email" type="email" autoComplete="email" />}
                    </form.AppField>
                    <form.AppField name="password">
                        {(field) => <field.TextField label="Password" type="password" autoComplete="new-password" />}
                    </form.AppField>
                    <form.SubmitButton>Create account</form.SubmitButton>
                </form.Form>
            </form.AppForm>
        </AuthLayout>
    )
}
