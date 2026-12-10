import { OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import { sampleAgentChoices } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionChips, type SessionChipsProps, type SessionChipsValue } from "./SessionChips"

const [claude, codex] = sampleAgentChoices as [(typeof sampleAgentChoices)[number], (typeof sampleAgentChoices)[number]]

function Stateful({ value, onChange, ...rest }: SessionChipsProps) {
    const [current, setCurrent] = useState<SessionChipsValue>(value)
    return (
        <div className="flex items-center gap-2">
            <SessionChips
                {...rest}
                value={current}
                onChange={(next) => {
                    onChange(next)
                    setCurrent(next)
                }}
            />
        </div>
    )
}

const meta = preview.meta({
    title: "Blocks/Sessions/SessionChips",
    component: SessionChips,
    tags: ["autodocs"],
    render: (args) => <Stateful {...args} />,
    args: {
        agents: sampleAgentChoices,
        value: { agent_id: claude.user_id, model: "opus-4.5", effort: "high" },
        onChange: fn(),
    },
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: /Claude Code/ })).toBeEnabled()
        await expect(canvas.getByRole("button", { name: "opus-4.5" })).toBeEnabled()
        await expect(canvas.getByRole("button", { name: "high" })).toBeEnabled()
    },
})

export const AgentPickerOpen = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /Claude Code/ }))
        await userEvent.click(await screen.findByRole("option", { name: /Codex/ }))
        await expect(args.onChange).toHaveBeenCalledWith({ agent_id: codex.user_id, model: null, effort: "high" })
    },
})

export const ModelPickerOpen = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "opus-4.5" }))
        await userEvent.click(await screen.findByRole("option", { name: "sonnet-4.5" }))
        await expect(args.onChange).toHaveBeenCalledWith({
            agent_id: claude.user_id,
            model: "sonnet-4.5",
            effort: "high",
        })
    },
})

export const AgentOffline = meta.story({
    args: {
        agents: [claude, { ...codex, state: "disconnected" }],
        value: { agent_id: codex.user_id, model: null, effort: null },
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: /Codex/ })).toBeEnabled()
        await expect(canvas.getByRole("button", { name: "Default model" })).toBeDisabled()
        await expect(canvas.getByRole("button", { name: "Default effort" })).toBeDisabled()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const PerfOpenAgentPicker = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: /Claude Code/ })
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                if (!screen.queryByPlaceholderText("Choose agent…")) return
                press(trigger)
                await waitFor(() => expect(screen.queryByPlaceholderText("Choose agent…")).toBeNull())
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})
