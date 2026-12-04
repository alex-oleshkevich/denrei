import { useRef } from "react"
import { useApiForm } from "@/components/app/form"
import { AuthLayout } from "@/layouts/AuthLayout"
import { slugify } from "@/lib/slug"

type WorkspaceNameScreenProps = {
    /** Prefilled from the user's name. */
    defaultName: string
    onSubmit: (values: { name: string; slug: string }) => Promise<unknown>
}

/** Every new account names its workspace; the URL slug follows the name until the user edits the slug. */
export function WorkspaceNameScreen({ defaultName, onSubmit }: WorkspaceNameScreenProps) {
    const form = useApiForm({ defaultValues: { name: defaultName, slug: slugify(defaultName) }, submit: onSubmit })
    const slugEdited = useRef(false)

    return (
        <AuthLayout title="Name your workspace" description="Your team's home in Denrei. You can change it later.">
            <form.AppForm>
                <form.Form>
                    <form.AppField
                        name="name"
                        listeners={{
                            onChange: ({ value }) => {
                                if (!slugEdited.current)
                                    form.setFieldValue("slug", slugify(value), { dontRunListeners: true })
                            },
                        }}
                    >
                        {(field) => <field.TextField label="Workspace name" autoFocus />}
                    </form.AppField>
                    <form.AppField name="slug" listeners={{ onChange: () => (slugEdited.current = true) }}>
                        {(field) => (
                            <field.TextField
                                label="Workspace URL"
                                prefix={`${location.host}/`}
                                description="Generated from the name; you can change it."
                            />
                        )}
                    </form.AppField>
                    <form.SubmitButton>Create workspace</form.SubmitButton>
                </form.Form>
            </form.AppForm>
        </AuthLayout>
    )
}
