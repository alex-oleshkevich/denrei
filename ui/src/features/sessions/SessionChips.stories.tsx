import { OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import { sampleProjects } from "@/test/sample-data"
import { sampleAgentChoices } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { AgentChip, ChoiceChip, type ChoiceChipProps, ProjectChip, RunnerChip } from "./SessionChips"

const laptop = sampleAgentChoices[0]?.runners[0]
const claudeRunners = sampleAgentChoices[0]?.runners ?? []
const codexRunners = sampleAgentChoices[1]?.runners ?? []
const claudeId = sampleAgentChoices[0]?.user_id ?? ""
const laptopId = laptop?.runner_id ?? ""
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
        await expect(canvas.getByRole("button", { name: "opus-4.5" })).toBeEnabled()
    },
})

export const DefaultChosen = meta.story({
    args: { value: null },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Default model" })).toBeEnabled()
    },
})

export const Disabled = meta.story({
    args: { disabled: true },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "opus-4.5" })).toBeDisabled()
    },
})

export const NoDefault = meta.story({
    args: { title: "Runner", defaultLabel: null, value: "laptop", choices: [{ id: "laptop", name: "laptop" }] },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "laptop" })).toBeEnabled()
    },
})

export const PickerOpen = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "opus-4.5" }))
        await expect(await screen.findByRole("option", { name: "sonnet-4.5" })).toBeVisible()
    },
})

export const PickerSelect = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "opus-4.5" }))
        await userEvent.click(await screen.findByRole("option", { name: "sonnet-4.5" }))
        await expect(args.onChange).toHaveBeenCalledWith("sonnet-4.5")
    },
})

export const ProjectPickerOpen = meta.story({
    render: (args) => <ProjectChip projects={sampleProjects} value={null} onChange={args.onChange} />,
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "No project" }))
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
        await userEvent.click(canvas.getByRole("button", { name: "No project" }))
        await userEvent.click(await screen.findByRole("option", { name: "Mobile app" }))
        await expect(args.onChange).toHaveBeenCalledWith(MOBILE_PROJECT)
    },
})

export const ProjectChosen = meta.story({
    render: (args) => <ProjectChip projects={sampleProjects} value={MOBILE_PROJECT} onChange={args.onChange} />,
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Mobile app" })).toBeEnabled()
    },
})

export const AgentPickerOpen = meta.story({
    render: (args) => <AgentChip agents={sampleAgentChoices} value={claudeId} onChange={args.onChange} />,
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Claude Code" }))
        const options = await screen.findAllByRole("option")
        await expect(options.map((option) => option.textContent)).toEqual(["Claude Code", "Codex", "Builder"])
    },
})

export const AgentPickerSelect = meta.story({
    render: (args) => <AgentChip agents={sampleAgentChoices} value={claudeId} onChange={args.onChange} />,
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Claude Code" }))
        await userEvent.click(await screen.findByRole("option", { name: "Codex" }))
        await expect(args.onChange).toHaveBeenCalledWith(sampleAgentChoices[1]?.user_id)
    },
})

export const RunnerPickerOpen = meta.story({
    render: (args) => <RunnerChip runners={claudeRunners} value={laptopId} onChange={args.onChange} />,
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "laptop" }))
        const options = await screen.findAllByRole("option")
        await expect(options.map((option) => option.textContent)).toEqual(["laptop", "studio"])
    },
})

export const RunnerPickerSelect = meta.story({
    render: (args) => <RunnerChip runners={claudeRunners} value={laptopId} onChange={args.onChange} />,
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "laptop" }))
        await userEvent.click(await screen.findByRole("option", { name: "studio" }))
        await expect(args.onChange).toHaveBeenCalledWith(claudeRunners[1]?.runner_id)
    },
})

export const RunnerPickerOffline = meta.story({
    render: (args) => (
        <RunnerChip runners={codexRunners} value={codexRunners[0]?.runner_id ?? null} onChange={args.onChange} />
    ),
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "ci-box-3" }))
        await expect(await screen.findByRole("option", { name: /ci-box-3 · Offline/ })).toBeVisible()
    },
})

export const NoRunners = meta.story({
    render: (args) => <RunnerChip runners={[]} value={null} onChange={args.onChange} />,
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Runner" })).toBeDisabled()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const PerfOpenRunnerPicker = meta.story({
    tags: ["perf", "!dev"],
    render: (args) => <RunnerChip runners={claudeRunners} value={laptopId} onChange={args.onChange} />,
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "laptop" })
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                if (!screen.queryByPlaceholderText("Runner")) return
                press(trigger)
                await waitFor(() => expect(screen.queryByPlaceholderText("Runner")).toBeNull())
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
        await expect(chipMark(canvas, "Claude Code")).toBe("m4.7")
        await expect(chipMark(canvas, "Codex")).toBe("M22.")
        await expect(chipMark(canvas, "Builder")).toBeUndefined()
    },
})
