import { Toaster } from "@denrei/kit/components/ui/toast"
import { HttpResponse, http } from "msw"
import { fn } from "storybook/test"
import { sampleIssues, sampleProjects } from "@/test/sample-data"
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
})

export const NoProjectsDoesNotLatch = meta.story({
    args: { projects: [] },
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
})
