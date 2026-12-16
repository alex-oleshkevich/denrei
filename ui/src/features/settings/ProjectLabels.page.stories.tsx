import { HttpResponse, http } from "msw"
import type { WorkspaceLabel } from "@/features/issues"
import { Route } from "@/routes/$workspace/settings/projects.$key_.labels"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters } from "@/test/screen-story"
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
})

export const Default = meta.story({})

/** The new label shows here only because it was created in this project. */
export const CreateLabel = meta.story({})

/** A project label may merge into another of its project's labels or into a workspace label. */
export const MergeTargets = meta.story({})

export const UnknownProject = meta.story({
    args: { projectKey: "ZZZ" },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
