import { Chip } from "@denrei/kit/components/app/pills"
import { fn } from "storybook/test"
import { sampleAgentChoices } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { RunsAsPicker } from "./RunsAsPicker"

const [claude] = sampleAgentChoices
const oneOffline = sampleAgentChoices.map((agent, index) =>
    index === 1 && agent.runner ? { ...agent, runner: { ...agent.runner, is_online: false } } : agent,
)

const meta = preview.meta({
    title: "Blocks/Loops/Runs as picker",
    component: RunsAsPicker,
    args: {
        agents: sampleAgentChoices,
        value: claude?.user_id ?? "",
        onChange: fn(),
        children: <Chip label={claude?.name ?? "Runs as"} />,
    },
})

export const Closed = meta.story({})

export const Open = meta.story({ args: { open: true } })

export const NoAgent = meta.story({ args: { open: true, value: "", children: <Chip label="Runs as" /> } })

export const RunnerOffline = meta.story({ args: { open: true, agents: oneOffline } })

export const NoAgents = meta.story({ args: { open: true, agents: [], value: "", children: <Chip label="Runs as" /> } })
