import { useRef } from "react"
import { useApiForm } from "@/components/app/form"
import { AuthLayout } from "@/layouts/AuthLayout"
import { sanitizeSlug, slugify } from "@/lib/slug"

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
        <AuthLayout
            title="Create a new workspace"
            description="Workspaces hold your projects, issues, releases and agents."
        >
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
                        {(field) => (
                            <field.TextField
                                label="Workspace name"
                                autoComplete="organization"
                                placeholder="Acme Inc."
                                autoFocus
                            />
                        )}
                    </form.AppField>
                    <form.AppField
                        name="slug"
                        listeners={{
                            onChange: ({ value }) => {
                                slugEdited.current = true
                                form.setFieldValue("slug", sanitizeSlug(value), { dontRunListeners: true })
                            },
                        }}
                    >
                        {(field) => (
                            <field.TextField
                                label="Workspace URL"
                                prefix={`${location.host}/`}
                                placeholder="acme"
                                spellCheck={false}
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
