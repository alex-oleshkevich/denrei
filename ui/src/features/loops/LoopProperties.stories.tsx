import { fn } from "storybook/test"
import { sampleMembers, sampleProjects } from "@/test/sample-data"
import { sampleAgentChoices } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { LoopProperties } from "./LoopProperties"
import { sampleLoop, sampleLoops } from "./loops-sample"

const people = sampleMembers.map(({ user_id, name }) => ({ id: user_id, name, hue: "blue" as const }))
const [claude, , builder] = sampleAgentChoices
const triage = sampleLoops[0] ?? sampleLoop()
const offlineAgents = sampleAgentChoices.map((agent) =>
    agent.runner ? { ...agent, runner: { ...agent.runner, is_online: false } } : agent,
)

const meta = preview.meta({
    title: "Blocks/Loops/Loop properties",
    component: LoopProperties,
    args: {
        loop: triage,
        workspace: "acme",
        timeZone: "Europe/Warsaw",
        canEdit: true,
        canChangeOwner: true,
        agents: sampleAgentChoices,
        agentsState: "ready",
        onRetryAgents: fn(),
        projects: sampleProjects,
        people,
        errors: {},
        upcomingRuns: triage.upcoming_runs.map((run) => new Date(run)),
        onPreview: fn(),
        onChange: fn(),
    },
    decorators: [
        (Story) => (
            <div className="w-72 p-4">
                <Story />
            </div>
        ),
    ],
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
            enabled: "Choose who it runs as before you turn it on.",
            agent_id: "Choose the agent that runs this loop.",
            recurrence: "Use a schedule the Repeat picker can show.",
        },
    },
})

export const ReadOnly = meta.story({ args: { canEdit: false, canChangeOwner: false } })

export const Dark = meta.story({ globals: { theme: "dark" } })
