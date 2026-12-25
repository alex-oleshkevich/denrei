import { useState } from "react"
import { fn } from "storybook/test"
import type { ProjectData } from "@/features/projects"
import { sampleProjects } from "@/test/sample-data"
import { sampleAgentChoices } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { AgentChip, ChoiceChip, type ChoiceChipProps, ProjectChip, type ProjectChipProps } from "./SessionChips"

const laptop = sampleAgentChoices[0]?.runner
const claudeId = sampleAgentChoices[0]?.user_id ?? ""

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

function StatefulProject({ projects, value }: Pick<ProjectChipProps, "projects" | "value">) {
    const [current, setCurrent] = useState(value)
    return (
        <div className="flex items-center gap-2">
            <ProjectChip projects={projects} value={current} onChange={setCurrent} />
        </div>
    )
}

const [apiProject, mobileProject] = sampleProjects as [ProjectData, ProjectData]
const longNamed: ProjectData = { ...apiProject, name: "Payments reconciliation and settlement platform" }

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

export const Default = meta.story({})

export const DefaultChosen = meta.story({
    args: { value: null },
})

export const Disabled = meta.story({
    args: { disabled: true },
})

export const DisabledWithReason = meta.story({
    args: { disabled: true, disabledReason: "Laptop is offline." },
})

export const NoDefault = meta.story({
    args: { title: "Agent", defaultLabel: null, value: "claude", choices: [{ id: "claude", name: "Claude Code" }] },
})

export const PickerOpen = meta.story({})

export const PickerSelect = meta.story({})

export const AgentPickerOpen = meta.story({
    render: (args) => <AgentChip agents={sampleAgentChoices} value={claudeId} onChange={args.onChange} />,
})

export const AgentPickerSelect = meta.story({
    render: (args) => <AgentChip agents={sampleAgentChoices} value={claudeId} onChange={args.onChange} />,
})

export const NoProjectChosen = meta.story({
    render: () => <StatefulProject projects={sampleProjects} value="" />,
})

export const ProjectChosen = meta.story({
    render: () => <StatefulProject projects={sampleProjects} value={mobileProject.project_id} />,
})

export const LongProjectName = meta.story({
    render: () => <StatefulProject projects={[longNamed]} value={longNamed.project_id} />,
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const PerfOpenModelPicker = meta.story({
    tags: ["perf", "!dev"],
})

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
})
