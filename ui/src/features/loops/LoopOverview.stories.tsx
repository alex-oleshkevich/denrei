import { fn } from "storybook/test"
import { sampleMembers, sampleProjects } from "@/test/sample-data"
import { sampleAgentChoices } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { LoopOverview } from "./LoopOverview"
import type { LoopView } from "./loops-data"
import { sampleLoops } from "./loops-sample"

const people = sampleMembers.map(({ user_id, name }) => ({ id: user_id, name, hue: "blue" as const }))
const runsOf = (loop?: LoopView) => loop?.upcoming_runs.map((run) => new Date(run))
const [triage, releaseNotes, , draft, billing] = sampleLoops

const meta = preview.meta({
    title: "Blocks/Loops/Loop overview",
    component: LoopOverview,
    parameters: { bare: true },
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
        upcomingRuns: runsOf(triage),
        onPreview: fn(),
        onChange: fn(),
    },
    decorators: [
        (Story) => (
            <div className="flex h-[720px] flex-col">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const Draft = meta.story({ args: { loop: draft, upcomingRuns: runsOf(draft) } })

export const LastRunFailed = meta.story({ args: { loop: releaseNotes, upcomingRuns: runsOf(releaseNotes) } })

export const FieldErrors = meta.story({
    args: {
        loop: draft,
        upcomingRuns: runsOf(draft),
        errors: {
            agent_id: "Choose the agent that runs this loop.",
            instructions: "Write the instructions.",
            recurrence: "Use a schedule the Repeat picker can show.",
        },
    },
})

export const MemberReadOnly = meta.story({ args: { canEdit: false, canChangeOwner: false } })

export const LongContent = meta.story({ args: { loop: billing, upcomingRuns: runsOf(billing) } })

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
