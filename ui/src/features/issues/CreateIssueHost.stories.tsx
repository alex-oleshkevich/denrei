import { Toaster } from "@denrei/kit/components/ui/toast"
import { HttpResponse, http } from "msw"
import { expect, fn, screen, waitFor } from "storybook/test"
import { openOverlay } from "@/commands"
import { isOverlayActive } from "@/commands/overlay-store"
import { sampleIssues, sampleLabels, sampleProjects } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { CreateIssueHost } from "./CreateIssueHost"

const meta = preview.meta({
    title: "Blocks/Issues/Create issue host",
    component: CreateIssueHost,
    args: { workspace: "acme", projects: sampleProjects, routeProjectKey: "MOB" },
})

export const OpensOnRequest = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.post("/api/workspaces/acme/projects/:projectId/issues", () =>
                HttpResponse.json(sampleIssues[0], { status: 201 }),
            ),
        )
    },
    play: async ({ userEvent }) => {
        openOverlay("createIssue")
        await userEvent.type(await screen.findByLabelText("Issue title"), "From the host")
        await waitFor(() => expect(screen.getByRole("button", { name: "Mobile app" })).toBeVisible())
    },
})

export const NoProjectsDoesNotLatch = meta.story({
    args: { projects: [] },
    play: async () => {
        // WHEN the dialog is requested in a workspace without projects
        openOverlay("createIssue")
        // THEN the request is dropped instead of waiting for projects to load
        await waitFor(() => expect(isOverlayActive("createIssue")).toBe(false))
    },
})

const onLabels = fn()

export const CreatesWithLabels = meta.story({
    beforeEach({ msw }) {
        onLabels.mockClear()
        msw.use(
            http.post("/api/workspaces/acme/projects/:projectId/issues", () =>
                HttpResponse.json(sampleIssues[0], { status: 201 }),
            ),
            http.put("/api/workspaces/acme/projects/:projectId/issues/:issueId/labels", async ({ request }) => {
                const body = (await request.json()) as { label_ids: string[] }
                onLabels(body)
                return HttpResponse.json({ ...sampleIssues[0], ...body })
            }),
        )
    },
    play: async ({ userEvent }) => {
        openOverlay("createIssue")
        await userEvent.type(await screen.findByLabelText("Issue title"), "From the host")
        await userEvent.click(screen.getByRole("button", { name: "Labels" }))
        await userEvent.click(await screen.findByRole("option", { name: "Frontend" }))
        await userEvent.keyboard("{Escape}")
        await userEvent.click(screen.getByRole("button", { name: /^Task/ }))
        await userEvent.click(await screen.findByRole("option", { name: /Task/ }))
        await userEvent.click(screen.getByRole("button", { name: /^Create issue/ }))

        const frontend = sampleLabels.find(({ name }) => name === "Frontend")
        await waitFor(() => expect(onLabels).toHaveBeenCalledWith({ label_ids: [frontend?.label_id] }))
    },
})

const onPost = fn()

export const LabelSaveFailureStillCreates = meta.story({
    decorators: [
        (Story) => (
            <Toaster>
                <Story />
            </Toaster>
        ),
    ],
    beforeEach({ msw }) {
        onPost.mockClear()
        msw.use(
            http.post("/api/workspaces/acme/projects/:projectId/issues", () => {
                onPost()
                return HttpResponse.json(sampleIssues[0], { status: 201 })
            }),
            http.put("/api/workspaces/acme/projects/:projectId/issues/:issueId/labels", () =>
                HttpResponse.json({ message: "Server exploded" }, { status: 500 }),
            ),
        )
    },
    play: async ({ userEvent }) => {
        openOverlay("createIssue")
        await userEvent.type(await screen.findByLabelText("Issue title"), "From the host")
        await userEvent.click(screen.getByRole("button", { name: "Labels" }))
        await userEvent.click(await screen.findByRole("option", { name: "Bug" }))
        await userEvent.keyboard("{Escape}")
        await userEvent.click(screen.getByRole("button", { name: /^Task/ }))
        await userEvent.click(await screen.findByRole("option", { name: /Task/ }))
        await userEvent.click(screen.getByRole("button", { name: /^Create issue/ }))

        await waitFor(() => expect(screen.getByText("Created MOB-12, labels not saved")).toBeVisible())
        await expect(screen.queryByRole("dialog", { name: "New issue" })).toBeNull()
        await expect(onPost).toHaveBeenCalledTimes(1)
    },
})
