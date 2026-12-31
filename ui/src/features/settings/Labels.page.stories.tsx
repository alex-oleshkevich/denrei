import { HttpResponse, http } from "msw"
import { openOverlay } from "@/commands"
import type { WorkspaceLabel } from "@/features/issues"
import { Route } from "@/routes/$workspace/settings/labels"
import { sampleLabels, sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters } from "@/test/screen-story"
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
})

export const Default = meta.story({})

/** Keyboard only: the new label shows in the list once the dialog closes, and the page stays. */
export const CreateLabel = meta.story({})

/** The issue label picker reads the same collection, so the new label is offered there at once. */
export const CreatedLabelInPicker = meta.story({})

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
})

export const EditLabel = meta.story({})

/** A failed save rolls the optimistic change back and says why. */
export const ArchiveFails = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.patch("/api/workspaces/acme/labels/:label_id", () =>
                HttpResponse.json({ message: "Server error" }, { status: 500 }),
            ),
        )
    },
})

export const Merge = meta.story({})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/acme/labels", () =>
                HttpResponse.json({ message: "Server error" }, { status: 500 }),
            ),
        )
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
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const Trashed = meta.story({
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} search={{ trashed: "1" }} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/acme/labels", ({ request }) =>
                HttpResponse.json(
                    new URL(request.url).searchParams.get("trashed") === "only"
                        ? sampleLabels.map((label) => ({ ...label, deleted_at: "2026-12-22T10:00:00Z" }))
                        : sampleLabels,
                ),
            ),
        )
    },
})
