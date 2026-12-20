import { defaultRecurrence, toRRule } from "@denrei/kit/lib/recurrence"
import { fn } from "storybook/test"
import { sampleMembers, sampleProjects, sampleUser } from "@/test/sample-data"
import { sampleAgentChoices } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { CreateLoopDialog, type LoopDraft } from "./CreateLoopDialog"
import { sampleLoop } from "./loops-sample"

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
        onPreview: fn(),
        onCreate: fn(async () => sampleLoop()),
        onOpenLoop: fn(),
        onOpenChange: fn(),
    },
    parameters: { layout: "fullscreen" },
})

export const Empty = meta.story({})

export const Filled = meta.story({ args: { defaults: filled } })

export const FieldErrors = meta.story({
    args: {
        defaults: filled,
        initialState: {
            fieldErrors: {
                instructions: "Write the instructions.",
                owner_id: "Only a workspace owner or admin can give a loop to someone else.",
                recurrence: "Use a schedule the Repeat picker can show.",
            },
        },
    },
})

export const Submitting = meta.story({ args: { defaults: filled, initialState: { isSubmitting: true } } })

export const MemberOwner = meta.story({ args: { defaults: filled, canChangeOwner: false } })

export const NoAgents = meta.story({ args: { agents: [], defaults: { ...empty, agent_id: "" } } })

export const AgentsLoading = meta.story({ args: { agents: [], agentsState: "loading" } })

export const AgentsError = meta.story({ args: { agents: [], agentsState: "error" } })

export const Dark = meta.story({ args: { defaults: filled }, globals: { theme: "dark" } })

export const Mobile = meta.story({
    args: { defaults: filled },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
