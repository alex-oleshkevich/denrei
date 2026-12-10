import { createRef } from "react"
import { expect, fn } from "storybook/test"
import { sampleAgentChoices, sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionDock } from "./SessionDock"
import type { SessionDetail } from "./sessions-data"
import { resetTime } from "./usage-format"

const sessionNamed = (id: string) => sampleSessionDetails.find((session) => session.session_id === id) as SessionDetail
const [claude, codex] = sampleAgentChoices as [(typeof sampleAgentChoices)[number], (typeof sampleAgentChoices)[number]]
const codexOffline = [claude, { ...codex, state: "disconnected" as const }]

const meta = preview.meta({
    title: "Blocks/Sessions/SessionDock",
    component: SessionDock,
    tags: ["autodocs"],
    args: {
        session: sessionNamed("session-2"),
        agents: sampleAgentChoices,
        onSend: fn(),
        inputRef: createRef<HTMLTextAreaElement>(),
    },
    decorators: [
        (Story) => (
            <div className="@container/panel mx-auto w-full max-w-doc">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Go ahead{Enter}")
        await expect(args.onSend).toHaveBeenCalledWith({
            text: "Go ahead",
            agent_id: claude.user_id,
            model: "opus-4.5",
            effort: "high",
        })
    },
})

export const Working = meta.story({
    args: { session: sessionNamed("session-1") },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Codex is working. Your message waits for the current step.")).toBeVisible()
    },
})

export const Waiting = meta.story({
    args: { session: sessionNamed("session-5"), agents: codexOffline },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Codex is offline. The session starts when it comes online.")).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Default model" })).toBeDisabled()
        await expect(canvas.getByRole("button", { name: "Default effort" })).toBeDisabled()
    },
})

export const Stopping = meta.story({
    args: { session: { ...sessionNamed("session-1"), stop_requested_at: new Date().toISOString() } },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Stopping…")).toBeVisible()
    },
})

export const Closed = meta.story({
    args: { session: sessionNamed("session-10") },
    play: async ({ canvas }) => {
        const field = canvas.getByRole("textbox", { name: "Message" })
        await expect(field).toBeDisabled()
        await expect(field).toHaveAttribute("placeholder", "This session is closed.")
    },
})

const limitWindow = sessionNamed("session-6").usage.quotas?.windows[0]

export const LimitHit = meta.story({
    args: { session: sessionNamed("session-6") },
    play: async ({ canvas }) => {
        await expect(
            canvas.getByText(
                `The 5-hour limit resets at ${resetTime(limitWindow?.resets_at as string)}. You can switch the agent or the model now.`,
            ),
        ).toBeVisible()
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
