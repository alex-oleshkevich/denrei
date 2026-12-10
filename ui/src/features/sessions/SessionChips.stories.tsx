import { OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import { sampleProjects } from "@/test/sample-data"
import { sampleAgentChoices } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { AgentChip, ChoiceChip, type ChoiceChipProps, ProjectChip } from "./SessionChips"

const laptop = sampleAgentChoices[0]?.runner
const claudeId = sampleAgentChoices[0]?.user_id ?? ""
const MOBILE_PROJECT = sampleProjects[1]?.project_id ?? ""

function Stateful({ value, onChange, ...rest }: ChoiceChipProps) {
    const [current, setCurrent] = useState(value)
    return (
        <div className="flex items-center gap-2">
            <ChoiceChip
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
    component: ChoiceChip,
    tags: ["autodocs"],
    render: (args) => <Stateful {...args} />,
    args: {
        title: "Model",
        defaultLabel: "Default model",
        choices: laptop?.models ?? [],
        value: "opus-4.5",
        onChange: fn(),
    },
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Model: opus-4.5" })).toBeEnabled()
    },
})

export const DefaultChosen = meta.story({
    args: { value: null },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Model: Default model" })).toBeEnabled()
    },
})

export const Disabled = meta.story({
    args: { disabled: true },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Model: opus-4.5" })).toBeDisabled()
    },
})

export const NoDefault = meta.story({
    args: { title: "Agent", defaultLabel: null, value: "claude", choices: [{ id: "claude", name: "Claude Code" }] },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Agent: Claude Code" })).toBeEnabled()
    },
})

export const PickerOpen = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Model: opus-4.5" }))
        await expect(await screen.findByRole("option", { name: "sonnet-4.5" })).toBeVisible()
    },
})

export const PickerSelect = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Model: opus-4.5" }))
        await userEvent.click(await screen.findByRole("option", { name: "sonnet-4.5" }))
        await expect(args.onChange).toHaveBeenCalledWith("sonnet-4.5")
    },
})

export const ProjectPickerOpen = meta.story({
    render: (args) => <ProjectChip projects={sampleProjects} value={null} onChange={args.onChange} />,
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Project: No project" }))
        const options = await screen.findAllByRole("option")
        await expect(options.map((option) => option.textContent)).toEqual([
            "No project",
            "API",
            "Mobile app",
            "Payments",
        ])
    },
})

export const ProjectPickerSelect = meta.story({
    render: (args) => <ProjectChip projects={sampleProjects} value={null} onChange={args.onChange} />,
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Project: No project" }))
        await userEvent.click(await screen.findByRole("option", { name: "Mobile app" }))
        await expect(args.onChange).toHaveBeenCalledWith(MOBILE_PROJECT)
    },
})

export const ProjectChosen = meta.story({
    render: (args) => <ProjectChip projects={sampleProjects} value={MOBILE_PROJECT} onChange={args.onChange} />,
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Project: Mobile app" })).toBeEnabled()
    },
})

export const AgentPickerOpen = meta.story({
    render: (args) => <AgentChip agents={sampleAgentChoices} value={claudeId} onChange={args.onChange} />,
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Agent: Claude Code" }))
        const options = await screen.findAllByRole("option")
        await expect(options.map((option) => option.textContent)).toEqual(["Claude Code", "Codex", "Builder"])
    },
})

export const AgentPickerSelect = meta.story({
    render: (args) => <AgentChip agents={sampleAgentChoices} value={claudeId} onChange={args.onChange} />,
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Agent: Claude Code" }))
        await userEvent.click(await screen.findByRole("option", { name: "Codex" }))
        await expect(args.onChange).toHaveBeenCalledWith(sampleAgentChoices[1]?.user_id)
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const PerfOpenModelPicker = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Model: opus-4.5" })
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                if (!screen.queryByPlaceholderText("Model")) return
                press(trigger)
                await waitFor(() => expect(screen.queryByPlaceholderText("Model")).toBeNull())
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})

const chipMark = (canvas: { getByRole: (role: "button", options: { name: string }) => HTMLElement }, name: string) =>
    canvas.getByRole("button", { name }).querySelector("svg:not(.lucide) path")?.getAttribute("d")?.slice(0, 4)

export const AgentLogos = meta.story({
    render: (args) => (
        <div className="flex gap-2">
            {sampleAgentChoices.map((agent) => (
                <AgentChip
                    key={agent.user_id}
                    agents={sampleAgentChoices}
                    value={agent.user_id}
                    onChange={args.onChange}
                />
            ))}
        </div>
    ),
    play: async ({ canvas }) => {
        await expect(chipMark(canvas, "Agent: Claude Code")).toBe("m4.7")
        await expect(chipMark(canvas, "Agent: Codex")).toBe("M22.")
        await expect(chipMark(canvas, "Agent: Builder")).toBeUndefined()
    },
})
