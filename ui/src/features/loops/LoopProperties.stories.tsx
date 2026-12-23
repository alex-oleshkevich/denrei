import { sampleAgentChoices } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { LoopProperties } from "./LoopProperties"
import { loopBlockArgs, mockLoopPreview, withLoopQueries } from "./loops-sample"

const [claude, , builder] = sampleAgentChoices
const triage = loopBlockArgs.loop
const offlineAgents = sampleAgentChoices.map((agent) =>
    agent.runner ? { ...agent, runner: { ...agent.runner, is_online: false } } : agent,
)

const meta = preview.meta({
    title: "Blocks/Loops/Loop properties",
    component: LoopProperties,
    args: loopBlockArgs,
    decorators: [withLoopQueries("w-72 p-4")],
    beforeEach({ msw }) {
        msw.use(mockLoopPreview())
    },
})

export const Default = meta.story({})

export const Off = meta.story({ args: { loop: { ...triage, enabled: false } } })

export const AgentsLoading = meta.story({ args: { agents: [], agentsState: "loading" } })

export const AgentsError = meta.story({ args: { agents: [], agentsState: "error" } })

export const NoAgents = meta.story({ args: { loop: { ...triage, agent: null }, agents: [] } })

export const NoRunner = meta.story({
    args: { loop: { ...triage, agent: builder ? { user_id: builder.user_id, name: builder.name } : null } },
})

export const RunnerOffline = meta.story({ args: { agents: offlineAgents } })

export const UnavailableAgent = meta.story({
    args: { agents: sampleAgentChoices.filter((agent) => agent.user_id !== claude?.user_id) },
})

export const FieldErrors = meta.story({
    args: {
        errors: {
            agent_id: "Choose the agent that runs this loop.",
            recurrence: "Use a schedule the Repeat picker can show.",
        },
    },
})

export const ReadOnly = meta.story({ args: { canEdit: false, canChangeOwner: false } })

export const TimeZoneUnknown = meta.story({ args: { timeZone: undefined } })
