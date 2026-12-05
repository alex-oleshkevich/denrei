import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "./button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldSeparator } from "./field"
import { Input } from "./input"

const meta = preview.meta({ component: Field, title: "Primitives/Field", tags: ["autodocs"] })

export const SignInForm = meta.story({
    render: () => (
        <form className="max-w-md">
            <FieldGroup>
                <Field>
                    <FieldLabel htmlFor="email">Email</FieldLabel>
                    <Input id="email" type="email" autoComplete="email" />
                </Field>
                <Field>
                    <FieldLabel htmlFor="password">Password</FieldLabel>
                    <Input id="password" type="password" autoComplete="current-password" />
                    <FieldDescription>At least 8 characters.</FieldDescription>
                </Field>
                <Button type="submit">Sign in</Button>
                <FieldSeparator>or</FieldSeparator>
                <Button variant="outline">Create an account</Button>
            </FieldGroup>
        </form>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByLabelText("Email")).toBeVisible()
        await expect(canvas.getByLabelText("Password")).toBeVisible()
    },
})

export const WithError = meta.story({
    render: () => (
        <FieldGroup className="max-w-md">
            <Field data-invalid="true">
                <FieldLabel htmlFor="slug">Workspace URL</FieldLabel>
                <Input id="slug" defaultValue="acme" aria-invalid="true" aria-describedby="slug-error" />
                <FieldError id="slug-error" errors={[{ message: "This URL is taken." }]} />
            </Field>
        </FieldGroup>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("alert")).toHaveTextContent("This URL is taken.")
    },
})

/** The label sits beside the control once the group is wide enough, and above it on a narrow panel. */
export const Responsive = meta.story({
    render: () => (
        <FieldGroup className="max-w-xl">
            <Field orientation="responsive">
                <FieldLabel htmlFor="name">Workspace name</FieldLabel>
                <Input id="name" defaultValue="Acme Inc" />
            </Field>
        </FieldGroup>
    ),
})
