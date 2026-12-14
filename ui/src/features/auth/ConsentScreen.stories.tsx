import { expect, fn, screen, waitFor } from "storybook/test"
import { ApiError } from "@/lib/api"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { ConsentInvalidScreen, ConsentLoadingScreen, ConsentScreen } from "./ConsentScreen"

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

export const ProjectsLoading = meta.story({
    args: { projects: [], isLoadingProjects: true },
})

export const ProjectsFailed = meta.story({
    args: { projects: [], isProjectsError: true },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Could not load projects. Try again.")).toBeVisible()
    },
})
