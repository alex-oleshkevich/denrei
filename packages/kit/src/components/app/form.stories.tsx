import { Profiler, type ProfilerOnRenderCallback } from "react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ApiError } from "../../lib/api-error"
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

const meta = preview.meta({
    component: DemoForm,
    title: "Components/Form",
    tags: ["autodocs"],
    args: { submit: fn(async () => undefined) },
})

export const Default = meta.story()

export const FieldError422 = meta.story({
    name: "Server message on the field",
    args: {
        submit: fn(async () => {
            throw new ApiError(422, "Invalid", { email: "These credentials do not match our records." })
        }),
    },
})

export const ResubmitAfterFieldError = meta.story({
    name: "Resubmit after a server error",
})

export const NetworkFailure = meta.story({
    name: "Server unreachable",
    args: {
        submit: fn(async () => {
            throw new TypeError("Failed to fetch")
        }),
    },
})

export const PerfTyping = meta.story({
    tags: ["perf", "!dev"],
})

const commits: Record<string, number> = {}

const countCommit: ProfilerOnRenderCallback = (id) => {
    commits[id] = (commits[id] ?? 0) + 1
}

function ShellProbe() {
    return null
}

function ProfiledForm() {
    const form = useApiForm({ defaultValues: { email: "", password: "" }, submit: async () => undefined })
    return (
        <form.AppForm>
            <form.Form>
                <Profiler id="shell" onRender={countCommit}>
                    <ShellProbe />
                </Profiler>
                <Profiler id="email" onRender={countCommit}>
                    <form.AppField name="email">
                        {(field) => <field.TextField label="Email" type="email" />}
                    </form.AppField>
                </Profiler>
                <Profiler id="password" onRender={countCommit}>
                    <form.AppField name="password">
                        {(field) => <field.TextField label="Password" type="password" />}
                    </form.AppField>
                </Profiler>
                <Profiler id="submit" onRender={countCommit}>
                    <form.SubmitButton>Sign in</form.SubmitButton>
                </Profiler>
            </form.Form>
        </form.AppForm>
    )
}

export const RenderCountWhileTyping = meta.story({
    render: () => <ProfiledForm />,
})
