import { Profiler, type ProfilerOnRenderCallback } from "react"
import { expect, fn, mocked, waitFor } from "storybook/test"
import { ApiError } from "@/lib/api"
import { INTERACTION_BUDGET_MS, p95ToFrameReady, typeInto } from "@/test/perf"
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

/** A server message on one field must not block a resubmit after the user fixes a different field. */
export const ResubmitAfterFieldError = meta.story({
    name: "Resubmit after a server error",
    play: async ({ args, canvas, userEvent }) => {
        mocked(args.submit).mockRejectedValueOnce(
            new ApiError(422, "Invalid", { email: "These credentials do not match our records." }),
        )
        await userEvent.type(canvas.getByLabelText("Email"), "a@b.co")
        await userEvent.type(canvas.getByLabelText("Password"), "wrong")
        await userEvent.click(canvas.getByRole("button", { name: "Sign in" }))
        await expect(await canvas.findByText(/These credentials do not match/)).toBeVisible()

        await userEvent.clear(canvas.getByLabelText("Password"))
        await userEvent.type(canvas.getByLabelText("Password"), "right")
        await userEvent.click(canvas.getByRole("button", { name: "Sign in" }))
        await waitFor(() => expect(args.submit).toHaveBeenCalledTimes(2))
        await expect(canvas.queryByText(/These credentials do not match/)).toBeNull()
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

/** A keystroke shows within one 120 Hz frame. */
export const PerfTyping = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const email = await canvas.findByLabelText<HTMLInputElement>("Email")
        const p95 = await p95ToFrameReady({ run: () => typeInto(email, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

/** Renders after mount, per part of the form, counted by React's `<Profiler>`. */
const commits: Record<string, number> = {}

const countCommit: ProfilerOnRenderCallback = (id) => {
    commits[id] = (commits[id] ?? 0) + 1
}

/** Renders when the form component does: its children are new elements every time. */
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

const KEYSTROKES = "hello, world"

/** Typing into one field re-renders that field only: not its sibling, the submit button or the form around them. */
export const RenderCountWhileTyping = meta.story({
    render: () => <ProfiledForm />,
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByLabelText("Email"))
        for (const key of Object.keys(commits)) commits[key] = 0

        await userEvent.keyboard(KEYSTROKES)

        await expect(commits.email).toBeGreaterThan(0)
        await expect({ shell: commits.shell, password: commits.password, submit: commits.submit }).toEqual({
            shell: 0,
            password: 0,
            submit: 0,
        })
    },
})
