import { expect, fn, screen } from "storybook/test"
import { sampleAgentChoices, sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionDock } from "./SessionDock"
import type { RunnerChoice, SessionDetail } from "./sessions-data"

const sessionNamed = (id: string) => sampleSessionDetails.find((session) => session.session_id === id) as SessionDetail
const runnerChoiceOf = (session: SessionDetail): RunnerChoice | undefined =>
    sampleAgentChoices
        .find((agent) => agent.user_id === session.agent.user_id)
        ?.runners.find((runner) => runner.runner_id === session.runner.runner_id)

const meta = preview.meta({
    title: "Blocks/Sessions/SessionDock",
    component: SessionDock,
    tags: ["autodocs"],
    args: {
        session: sessionNamed("session-6"),
        workspace: "acme",
        runnerChoice: runnerChoiceOf(sessionNamed("session-6")),
        onSend: fn(async () => undefined),
        onSetOptions: fn(),
    },
    decorators: [
        (Story) => (
            <div className="@container/panel mx-auto w-full max-w-doc">
                <Story />
            </div>
        ),
    ],
})

export const Idle = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Go ahead{Enter}")
        await expect(args.onSend).toHaveBeenCalledWith({ text: "Go ahead", file_ids: [] })
    },
})

export const Running = meta.story({
    args: { session: sessionNamed("session-1"), runnerChoice: runnerChoiceOf(sessionNamed("session-1")) },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Claude Code is working. Your message waits until it finishes.")).toBeVisible()
    },
})

export const Asking = meta.story({
    args: { session: sessionNamed("session-2"), runnerChoice: runnerChoiceOf(sessionNamed("session-2")) },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Claude Code is waiting for approval above.")).toBeVisible()
    },
})

export const RunnerOffline = meta.story({
    args: { session: sessionNamed("session-3"), runnerChoice: runnerChoiceOf(sessionNamed("session-3")) },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("ci-box-3 is offline. Your message waits until it is back.")).toBeVisible()
        await expect(canvas.getByRole("button", { name: "gpt-5" })).toBeDisabled()
        await expect(canvas.getByRole("button", { name: "medium" })).toBeDisabled()
    },
})

export const ChangeModel = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "sonnet-4.5" }))
        await userEvent.click(await screen.findByRole("option", { name: "opus-4.5" }))
        await expect(args.onSetOptions).toHaveBeenCalledWith({ model: "opus-4.5", effort: "medium" })
    },
})

export const Closed = meta.story({
    args: { session: sessionNamed("session-7"), runnerChoice: undefined },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("This session is closed.")).toBeVisible()
        await expect(canvas.getByRole("link", { name: "New session" })).toHaveAttribute("href", "/acme/sessions/new")
        await expect(canvas.queryByRole("textbox", { name: "Message" })).toBeNull()
    },
})

export const LongText = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(
            canvas.getByRole("textbox", { name: "Message" }),
            "A long message that wraps over several lines so the field grows with its content. ".repeat(3),
        )
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
