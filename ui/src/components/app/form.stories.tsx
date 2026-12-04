import { expect, fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../.storybook/preview"
import { useApiForm } from "./form"

type DemoFormProps = { submit: (values: { email: string; password: string }) => Promise<unknown> }

function DemoForm({ submit }: DemoFormProps) {
    const form = useApiForm({ defaultValues: { email: "", password: "" }, submit })
    return (
        <form.AppForm>
            <form.Form>
                <form.AppField name="email">{(field) => <field.TextField label="Email" type="email" />}</form.AppField>
                <form.AppField name="password">
                    {(field) => <field.TextField label="Password" type="password" />}
                </form.AppField>
                <form.SubmitButton>Sign in</form.SubmitButton>
            </form.Form>
        </form.AppForm>
    )
}

const meta = preview.meta({ component: DemoForm, args: { submit: fn(async () => undefined) } })

export const Default = meta.story()

export const FieldError422 = meta.story({
    name: "Server message on the field",
    args: {
        submit: fn(async () => {
            throw new ApiError(422, "Invalid", { email: "These credentials do not match our records." })
        }),
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByLabelText("Email"), "a@b.co")
        await userEvent.type(canvas.getByLabelText("Password"), "wrong")
        await userEvent.click(canvas.getByRole("button", { name: "Sign in" }))
        await expect(await canvas.findByText(/These credentials do not match/)).toBeVisible()
    },
})

export const NetworkFailure = meta.story({
    name: "Server unreachable",
    args: {
        submit: fn(async () => {
            throw new TypeError("Failed to fetch")
        }),
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByLabelText("Email"), "a@b.co")
        await userEvent.type(canvas.getByLabelText("Password"), "x")
        await userEvent.click(canvas.getByRole("button", { name: "Sign in" }))
        await expect(await canvas.findByRole("alert")).toHaveTextContent("Could not reach the server")
    },
})
