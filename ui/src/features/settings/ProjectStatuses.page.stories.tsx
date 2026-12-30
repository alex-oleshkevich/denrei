import { delay, HttpResponse, http } from "msw"
import type { WorkspaceMembership } from "@/auth/queries"
import { Route } from "@/routes/$workspace/settings/projects.$key.statuses"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const STATUSES_URL = "/api/workspaces/:slug/projects/:project_id/release-statuses"

let workspaceNumber = 0

// The data layer caches collections per workspace across stories, so each story gets a workspace of its own.
const statusesPage = () => {
    workspaceNumber += 1
    const slug = `story-statuses-${workspaceNumber}`
    const user = { ...sampleUser, workspaces: [{ ...(sampleUser.workspaces[0] as WorkspaceMembership), slug }] }
    return () => <AppAt to={Route.to} params={{ workspace: slug, key: "MOB" }} user={user} />
}

const meta = preview.meta({
    title: "Pages/Settings/Project statuses",
    parameters: screen,
})

export const Default = meta.story({ render: statusesPage() })

export const Loading = meta.story({
    render: statusesPage(),
    beforeEach({ msw }) {
        msw.use(http.get(STATUSES_URL, async () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    render: statusesPage(),
    beforeEach({ msw }) {
        msw.use(http.get(STATUSES_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})

export const Mobile = meta.story({
    render: statusesPage(),
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
