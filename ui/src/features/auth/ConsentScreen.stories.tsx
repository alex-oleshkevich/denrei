import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { ConsentInvalidScreen, ConsentLoadingScreen, ConsentScreen } from "./ConsentScreen"

const agents = [
    { user_id: "a-builder", name: "Builder" },
    { user_id: "a-reviewer", name: "Reviewer" },
]

const meta = preview.meta({
    component: ConsentScreen,
    title: "Blocks/Auth/Consent",
    args: {
        clientName: "Claude Code",
        canWrite: true,
        workspaces: [
            { slug: "acme", name: "Acme Studio" },
            { slug: "labs", name: "Labs" },
        ],
        workspace: "acme",
        onWorkspaceChange: fn(),
        projects: sampleProjects,
        onDecide: fn(async () => undefined),
    },
})

export const Allow = meta.story({})

export const ReadOnlyRequest = meta.story({
    args: { canWrite: false },
})

export const ReadOnlySendsRead = meta.story({
    args: { canWrite: false },
})

export const OneWorkspace = meta.story({
    args: { workspaces: [{ slug: "acme", name: "Acme Studio" }] },
})

export const SeveralWorkspaces = meta.story({})

export const SwitchOff = meta.story({})

export const ProjectFound = meta.story({
    args: { projectKey: "PAY" },
})

export const ProjectMissing = meta.story({
    args: { projectKey: "NOPE" },
})

export const ProjectKeyLoading = meta.story({
    args: { projectKey: "PAY", projects: [], isLoadingProjects: true },
})

export const Deny = meta.story({})

export const Refused = meta.story({
    args: {
        onDecide: fn(async () => {
            throw new ApiError(400, "Not Found")
        }),
    },
})

export const Loading = meta.story({
    render: () => <ConsentLoadingScreen />,
})

export const InvalidRequest = meta.story({
    render: () => <ConsentInvalidScreen />,
})

export const LongClientName = meta.story({
    args: { clientName: "A".repeat(80) },
})

export const WithNotice = meta.story({
    args: {
        notice: "Only allow this if you just ran denrei login yourself.",
    },
})

export const ChosenProjects = meta.story({})

export const AllProjectsRowResets = meta.story({})

export const RunnerSignIn = meta.story({
    args: { clientName: "Denrei Runner", agents },
})

export const RunnerRefused = meta.story({
    args: {
        clientName: "Denrei Runner",
        agents,
        onDecide: fn(async () => {
            throw new ApiError(422, "Invalid", {
                agent_id: "Builder already has a runner (laptop). Delete it in Settings → Runners first.",
            })
        }),
    },
})

export const RunnerNoAgents = meta.story({
    args: { clientName: "Denrei Runner", agents: [] },
})

export const AgentsLoading = meta.story({
    args: { clientName: "Denrei Runner", agents: [], isLoadingAgents: true },
})

export const AgentsFailed = meta.story({
    args: { clientName: "Denrei Runner", agents: [], isAgentsError: true },
})

export const PerfPickerOpen = meta.story({
    args: { clientName: "Denrei Runner", agents },
    tags: ["perf", "!dev"],
})

export const ProjectsLoading = meta.story({
    args: { projects: [], isLoadingProjects: true },
})

export const ProjectsFailed = meta.story({
    args: { projects: [], isProjectsError: true },
})
