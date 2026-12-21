import { defaultRecurrence, toRRule } from "@denrei/kit/lib/recurrence"
import { QueryClientProvider } from "@tanstack/react-query"
import { fn } from "storybook/test"
import { queryClient } from "@/lib/query-client"
import { sampleMembers, sampleProjects, sampleUser } from "@/test/sample-data"
import { sampleAgentChoices } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { CreateLoopDialog, type LoopDraft } from "./CreateLoopDialog"
import { mockLoopPreview, sampleLoop } from "./loops-sample"

const people = sampleMembers.map(({ user_id, name }) => ({ id: user_id, name, hue: "blue" as const }))

const empty: LoopDraft = {
    title: "",
    description: "",
    instructions: "",
    agent_id: sampleAgentChoices[0]?.user_id ?? "",
    project_id: "",
    owner_id: sampleUser.user_id,
    recurrence: toRRule(defaultRecurrence),
    starts_on: "2026-12-21",
}

const filled: LoopDraft = {
    ...empty,
    title: "Triage new bugs",
    description: "Label and route every bug filed since the last run.",
    instructions: "Read the bugs filed since the last run.\n\n- Add a priority\n- Assign the owner of the area",
    project_id: sampleProjects[1]?.project_id ?? "",
}

const meta = preview.meta({
    title: "Blocks/Loops/Create loop dialog",
    component: CreateLoopDialog,
    args: {
        workspace: "acme",
        timeZone: "Europe/Warsaw",
        defaults: empty,
        agents: sampleAgentChoices,
        agentsState: "ready",
        onRetryAgents: fn(),
        projects: sampleProjects,
        people,
        canChangeOwner: true,
        onCreate: fn(async () => sampleLoop()),
        onOpenLoop: fn(),
        onOpenChange: fn(),
    },
    parameters: { layout: "fullscreen" },
    decorators: [
        (Story) => (
            <QueryClientProvider client={queryClient}>
                <Story />
            </QueryClientProvider>
        ),
    ],
    beforeEach({ msw }) {
        msw.use(mockLoopPreview())
    },
})

export const Empty = meta.story({})

export const Filled = meta.story({ args: { defaults: filled } })

export const MemberOwner = meta.story({ args: { defaults: filled, canChangeOwner: false } })
