import { closeWithEscape, PICKER_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { expect, fn, screen, waitFor } from "storybook/test"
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

export const Allow = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Allow" }))
        await expect(args.onDecide).toHaveBeenCalledWith({
            workspace: "acme",
            scope: "write",
            project_ids: null,
            allow: true,
        })
    },
})

export const ReadOnlyRequest = meta.story({
    args: { canWrite: false },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("switch", { name: "Can make changes" })).toBeNull()
        await expect(canvas.getByText("Cannot make changes")).toBeVisible()
    },
})

export const ReadOnlySendsRead = meta.story({
    args: { canWrite: false },
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Allow" }))
        await expect(args.onDecide).toHaveBeenCalledWith(expect.objectContaining({ scope: "read" }))
    },
})

export const OneWorkspace = meta.story({
    args: { workspaces: [{ slug: "acme", name: "Acme Studio" }] },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("It wants to work in Acme Studio for you.")).toBeVisible()
        await expect(canvas.queryByRole("button", { name: "Workspace: Acme Studio" })).toBeNull()
    },
})

export const SeveralWorkspaces = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Workspace: Acme Studio" })).toBeVisible()
    },
})

export const SwitchOff = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("switch", { name: "Can make changes" }))
        await userEvent.click(canvas.getByRole("button", { name: "Allow" }))
        await expect(args.onDecide).toHaveBeenCalledWith(expect.objectContaining({ scope: "read" }))
    },
})

export const ProjectFound = meta.story({
    args: { projectKey: "PAY" },
    play: async ({ canvas, userEvent, args }) => {
        await expect(canvas.getByText("Payments")).toBeVisible()
        await expect(canvas.getByText("PAY")).toBeVisible()
        await expect(canvas.queryByRole("button", { name: /^Projects: / })).toBeNull()
        await userEvent.click(canvas.getByRole("button", { name: "Allow" }))
        await expect(args.onDecide).toHaveBeenCalledWith({
            workspace: "acme",
            scope: "write",
            project_ids: [sampleProjects[2]?.project_id],
            allow: true,
        })
    },
})

export const ProjectMissing = meta.story({
    args: { projectKey: "NOPE" },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("This workspace has no project NOPE.")).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Allow" })).toBeDisabled()
    },
})

export const ProjectKeyLoading = meta.story({
    args: { projectKey: "PAY", projects: [], isLoadingProjects: true },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Allow" })).toBeDisabled()
    },
})

export const Deny = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Deny" }))
        await expect(args.onDecide).toHaveBeenCalledWith(expect.objectContaining({ allow: false }))
    },
})

export const Refused = meta.story({
    args: {
        onDecide: fn(async () => {
            throw new ApiError(400, "Not Found")
        }),
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Allow" }))
        await waitFor(() => expect(canvas.getByText("Not Found")).toBeVisible())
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
    play: async ({ canvas }) => {
        await expect(canvas.getAllByText(/A{80}/)).toHaveLength(1)
    },
})

export const WithNotice = meta.story({
    args: {
        notice: "Only allow this if you just ran denrei login yourself.",
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByText(/Only allow this if you just ran/)).toBeVisible()
    },
})

export const ChosenProjects = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Projects: All projects" }))
        await userEvent.click(await screen.findByRole("option", { name: "Payments" }))
        await userEvent.keyboard("{Escape}")
        await userEvent.click(canvas.getByRole("button", { name: "Allow" }))
        await expect(args.onDecide).toHaveBeenCalledWith({
            workspace: "acme",
            scope: "write",
            project_ids: [sampleProjects[2]?.project_id],
            allow: true,
        })
    },
})

export const AllProjectsRowResets = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Projects: All projects" }))
        await userEvent.click(await screen.findByRole("option", { name: "Payments" }))
        await userEvent.click(await screen.findByRole("option", { name: "All projects" }))
        await userEvent.click(canvas.getByRole("button", { name: "Allow" }))
        await expect(args.onDecide).toHaveBeenCalledWith(expect.objectContaining({ project_ids: null }))
    },
})

export const RunnerSignIn = meta.story({
    args: { clientName: "Denrei Runner", agents },
    play: async ({ canvas, userEvent, args }) => {
        await expect(canvas.getByRole("button", { name: "Act as: Builder" })).toBeVisible()
        await expect(canvas.getByText("Members of Acme Studio can run Builder on this machine.")).toBeVisible()
        await expect(canvas.queryByText("Projects")).toBeNull()
        await expect(canvas.queryByRole("switch", { name: "Can make changes" })).toBeNull()
        await userEvent.click(canvas.getByRole("button", { name: "Act as: Builder" }))
        await userEvent.click(await screen.findByRole("option", { name: "Reviewer" }))
        await userEvent.click(canvas.getByRole("button", { name: "Allow" }))
        await expect(args.onDecide).toHaveBeenCalledWith({
            workspace: "acme",
            scope: "write",
            project_ids: null,
            agent_id: "a-reviewer",
            allow: true,
        })
    },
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
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Allow" }))
        await waitFor(() =>
            expect(
                canvas.getByText("Builder already has a runner (laptop). Delete it in Settings → Runners first."),
            ).toBeVisible(),
        )
    },
})

export const RunnerNoAgents = meta.story({
    args: { clientName: "Denrei Runner", agents: [] },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("No agents yet. Add one in Settings → Agents.")).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Allow" })).toBeDisabled()
    },
})

export const AgentsLoading = meta.story({
    args: { clientName: "Denrei Runner", agents: [], isLoadingAgents: true },
    play: async ({ canvas }) => {
        await expect(canvas.queryByText(/No agents yet/)).toBeNull()
        await expect(canvas.getByRole("button", { name: "Allow" })).toBeDisabled()
    },
})

export const AgentsFailed = meta.story({
    args: { clientName: "Denrei Runner", agents: [], isAgentsError: true },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Could not load agents. Try again.")).toBeVisible()
        await expect(canvas.queryByText(/No agents yet/)).toBeNull()
    },
})

export const PerfPickerOpen = meta.story({
    args: { clientName: "Denrei Runner", agents },
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Act as: Builder" })
        const p95 = await p95ToFrameReady({
            prepare: () => closeWithEscape("[data-slot=popover-content]"),
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(PICKER_BUDGET_MS)
    },
})

export const ProjectsLoading = meta.story({
    args: { projects: [], isLoadingProjects: true },
})

export const ProjectsFailed = meta.story({
    args: { projects: [], isProjectsError: true },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Could not load projects. Try again.")).toBeVisible()
    },
})
