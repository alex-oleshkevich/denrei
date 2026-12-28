import { delay, HttpResponse, http } from "msw"
import type { WorkspaceMembership } from "@/auth/queries"
import { Route } from "@/routes/$workspace/projects.$key.environments.index"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import type { EnvironmentData } from "./environments-data"
import { sampleEnvironments, sampleHistory } from "./environments-sample"

const PROJECT_PATH = "/api/workspaces/:slug/projects/:project_id"
const ENVIRONMENTS_URL = `${PROJECT_PATH}/environments`

const mockEnvironments = (environments: readonly EnvironmentData[]) => [
    http.get(ENVIRONMENTS_URL, () => HttpResponse.json(environments)),
    http.get(`${PROJECT_PATH}/deployments`, ({ request }) => {
        const environment_id = new URL(request.url).searchParams.get("environment_id")
        const deployments = sampleHistory.filter((deployment) => deployment.environment_id === environment_id)
        return HttpResponse.json({ deployments, next_cursor: null })
    }),
]

let workspaceNumber = 0

const environmentsPage = (role = "owner") => {
    workspaceNumber += 1
    const slug = `story-environments-${workspaceNumber}`
    const user = {
        ...sampleUser,
        workspaces: [{ ...(sampleUser.workspaces[0] as WorkspaceMembership), slug, role }],
    }
    return () => <AppAt to={Route.to} params={{ workspace: slug, key: "MOB" }} user={user} />
}

const meta = preview.meta({
    title: "Pages/Projects/Environments",
    parameters: screen,
})

export const Default = meta.story({
    render: environmentsPage(),
    beforeEach({ msw }) {
        msw.use(...mockEnvironments(sampleEnvironments))
    },
})

export const Member = meta.story({
    render: environmentsPage("member"),
    beforeEach({ msw }) {
        msw.use(...mockEnvironments(sampleEnvironments))
    },
})

export const Empty = meta.story({
    render: environmentsPage(),
    beforeEach({ msw }) {
        msw.use(...mockEnvironments([]))
    },
})

export const Loading = meta.story({
    render: environmentsPage(),
    beforeEach({ msw }) {
        msw.use(http.get(ENVIRONMENTS_URL, () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    render: environmentsPage(),
    beforeEach({ msw }) {
        msw.use(http.get(ENVIRONMENTS_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})

export const Dark = meta.story({
    render: environmentsPage(),
    globals: { theme: "dark" },
    beforeEach({ msw }) {
        msw.use(...mockEnvironments(sampleEnvironments))
    },
})

export const Mobile = meta.story({
    render: environmentsPage(),
    globals: { viewport: { value: "mobile1", isRotated: false } },
    beforeEach({ msw }) {
        msw.use(...mockEnvironments(sampleEnvironments))
    },
})
