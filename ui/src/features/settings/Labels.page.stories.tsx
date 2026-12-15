import { HttpResponse, http } from "msw"
import { expect, screen, waitFor } from "storybook/test"
import { isOverlayRequestPending, openOverlay } from "@/commands"
import type { WorkspaceLabel } from "@/features/issues"
import { Route } from "@/routes/$workspace/settings/labels"
import { sampleLabels, sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const NEW_LABEL_ID = "01900000-0000-7000-8000-000000000300"
const duplicateName = "A label with this name already exists here or in the workspace."

const labelById = new Map(sampleLabels.map((label) => [label.label_id, label]))

const createLabel = http.post("/api/workspaces/acme/labels", async ({ request }) => {
    const input = (await request.json()) as Omit<WorkspaceLabel, "label_id" | "archived_at">
    return HttpResponse.json({ ...input, label_id: NEW_LABEL_ID, archived_at: null }, { status: 201 })
})

const updateLabel = http.patch("/api/workspaces/acme/labels/:label_id", async ({ params, request }) => {
    const change = (await request.json()) as Partial<WorkspaceLabel>
    return HttpResponse.json({ ...labelById.get(String(params.label_id)), ...change })
})

const mergeLabel = http.post("/api/workspaces/acme/labels/:label_id/merge", async ({ request }) => {
    const { into_label_id } = (await request.json()) as { into_label_id: string }
    return HttpResponse.json(labelById.get(into_label_id))
})

/** Workspace labels: project labels stay on their project's page. */
const meta = preview.meta({
    title: "Pages/Settings/Labels",
    parameters: screenParameters,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(createLabel, updateLabel, mergeLabel)
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("button", { name: "Bug" })).toBeVisible()
    },
})

export const Default = meta.story({
    play: async (context) => {
        await meta.input.play?.(context)
        const { canvas } = context
        await expect(canvas.getByRole("link", { name: "Labels" })).toHaveAttribute("data-status", "active")
        await expect(canvas.queryByText("iOS")).toBeNull()
        await expect(canvas.queryByText("Refunds")).toBeNull()
    },
})

/** Keyboard only: the new label shows in the list once the dialog closes, and the page stays. */
export const CreateLabel = meta.story({
    play: async (context) => {
        await meta.input.play?.(context)
        const { canvas, userEvent } = context
        canvas.getByRole("button", { name: "New label" }).focus()
        await userEvent.keyboard("{Enter}")
        await screen.findByRole("dialog", { name: "New label" })
        await userEvent.keyboard("Docs{Enter}")
        await waitFor(() => expect(canvas.getByRole("button", { name: "Docs" })).toBeVisible())
        await expect(screen.queryByRole("dialog")).toBeNull()
        await expect(canvas.getByRole("heading", { name: "Labels", level: 1 })).toBeVisible()
    },
})

/** The issue label picker reads the same collection, so the new label is offered there at once. */
export const CreatedLabelInPicker = meta.story({
    play: async (context) => {
        await meta.input.play?.(context)
        const { canvas, userEvent } = context
        await userEvent.click(canvas.getByRole("button", { name: "New label" }))
        await userEvent.type(await screen.findByLabelText("Name"), "Docs{Enter}")
        await canvas.findByRole("button", { name: "Docs" })
        openOverlay("createIssue")
        await userEvent.click(await screen.findByRole("button", { name: "Labels" }))
        await expect(await screen.findByRole("option", { name: "Docs" })).toBeInTheDocument()
    },
})

export const DuplicateName = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.post("/api/workspaces/acme/labels", () =>
                HttpResponse.json(
                    { message: "The given data was invalid.", errors: { name: [duplicateName] } },
                    { status: 422 },
                ),
            ),
        )
    },
    play: async (context) => {
        await meta.input.play?.(context)
        const { canvas, userEvent } = context
        await userEvent.click(canvas.getByRole("button", { name: "New label" }))
        await userEvent.type(await screen.findByLabelText("Name"), "Bug{Enter}")
        await waitFor(() => expect(screen.getByText(duplicateName)).toBeVisible())
        await expect(screen.getByRole("dialog", { name: "New label" })).toBeVisible()
    },
})

export const EditLabel = meta.story({
    play: async (context) => {
        await meta.input.play?.(context)
        const { canvas, userEvent } = context
        await userEvent.click(canvas.getByRole("button", { name: "Bug" }))
        await userEvent.type(await screen.findByLabelText("Description"), "Something is broken")
        await userEvent.click(screen.getByRole("button", { name: "Save" }))
        await waitFor(() => expect(canvas.getByText("Something is broken")).toBeVisible())
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    },
})

/** A failed save rolls the optimistic change back and says why. */
export const ArchiveFails = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.patch("/api/workspaces/acme/labels/:label_id", () =>
                HttpResponse.json({ message: "Server error" }, { status: 500 }),
            ),
        )
    },
    play: async (context) => {
        await meta.input.play?.(context)
        const { canvas, userEvent } = context
        await userEvent.click(canvas.getByRole("button", { name: "Actions for Bug" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Archive" }))
        await waitFor(() => expect(screen.getByText("Server error")).toBeVisible())
        await expect(canvas.getByRole("button", { name: "Bug" })).toBeEnabled()
    },
})

export const Merge = meta.story({
    play: async (context) => {
        await meta.input.play?.(context)
        const { canvas, userEvent } = context
        await userEvent.click(canvas.getByRole("button", { name: "Actions for Bug" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Merge…" }))
        await userEvent.click(await screen.findByRole("radio", { name: /Performance/ }))
        await userEvent.click(screen.getByRole("button", { name: "Merge" }))
        await waitFor(() => expect(screen.getByText("Merged “Bug” into “Performance”")).toBeVisible())
        await waitFor(() => expect(canvas.queryByRole("button", { name: "Bug" })).toBeNull())
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/acme/labels", () =>
                HttpResponse.json({ message: "Server error" }, { status: 500 }),
            ),
        )
    },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByText("Could not load labels.")).toBeVisible())
    },
})

export const LoadErrorDropsTheCreateRequest = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/acme/labels", () =>
                HttpResponse.json({ message: "Server error" }, { status: 500 }),
            ),
        )
        openOverlay("createLabel")
    },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByText("Could not load labels.")).toBeVisible())
        await waitFor(() => expect(isOverlayRequestPending()).toBe(false))
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
