import { HttpResponse, http } from "msw"
import { expect, screen, waitFor } from "storybook/test"
import type { WorkspaceLabel } from "@/features/issues"
import { Route } from "@/routes/$workspace/settings/projects.$key_.labels"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const NEW_LABEL_ID = "01900000-0000-7000-8000-000000000301"

const createLabel = http.post("/api/workspaces/acme/labels", async ({ request }) => {
    const input = (await request.json()) as Omit<WorkspaceLabel, "label_id" | "archived_at">
    return HttpResponse.json({ ...input, label_id: NEW_LABEL_ID, archived_at: null }, { status: 201 })
})

/** A project's own labels; workspace labels and other projects' labels are not shown here. */
const meta = preview.meta({
    title: "Pages/Settings/Project labels",
    parameters: screenParameters,
    args: { projectKey: "MOB" },
    render: ({ projectKey }) => (
        <AppAt to={Route.to} params={{ workspace: "acme", key: projectKey }} user={sampleUser} />
    ),
    beforeEach({ msw }) {
        msw.use(createLabel)
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("button", { name: "iOS" })).toBeVisible()
    },
})

export const Default = meta.story({
    play: async (context) => {
        await meta.input.play?.(context)
        const { canvas } = context
        for (const name of ["Bug", "Frontend", "Refunds"]) await expect(canvas.queryByText(name)).toBeNull()
    },
})

/** The new label shows here only because it was created in this project. */
export const CreateLabel = meta.story({
    play: async (context) => {
        await meta.input.play?.(context)
        const { canvas, userEvent } = context
        await userEvent.click(canvas.getByRole("button", { name: "New label" }))
        await userEvent.type(await screen.findByLabelText("Name"), "Push notifications{Enter}")
        await waitFor(() => expect(canvas.getByRole("button", { name: "Push notifications" })).toBeVisible())
    },
})

/** A project label may merge into another of its project's labels or into a workspace label. */
export const MergeTargets = meta.story({
    play: async (context) => {
        await meta.input.play?.(context)
        const { canvas, userEvent } = context
        await userEvent.click(canvas.getByRole("button", { name: "Actions for iOS" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Merge…" }))
        await expect(await screen.findByRole("radio", { name: /Bug/ })).toBeInTheDocument()
        await expect(screen.queryByRole("radio", { name: /Refunds/ })).toBeNull()
        await expect(screen.queryByRole("radio", { name: /Legacy/ })).toBeNull()
    },
})

export const UnknownProject = meta.story({
    args: { projectKey: "ZZZ" },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByText("Page not found")).toBeVisible())
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
