import { HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/projects.$key.overview"
import { mockWriterDialog, overviewLoop, sampleOverview } from "@/test/overview-samples"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import type { OverviewView } from "./overview-data"

const all = sampleOverview()
const inMobile = ({ project_key }: { project_key: string | null }) => project_key === "MOB"
const mobileOverview = {
    ...all,
    waiting: all.waiting.filter(inMobile),
    epics: all.epics.filter(inMobile),
    pull_requests: all.pull_requests.filter(inMobile),
    releases: all.releases.filter(inMobile),
}
const workspaceLoop = { ...overviewLoop, title: "Overview of all projects" }
const writtenByWorkspace = { ...mobileOverview, loop: workspaceLoop, is_workspace_writer: true }

const meta = preview.meta({
    title: "Pages/Overview/Project overview",
    parameters: screen,
    render: (_, { parameters }) => (
        <AppAt to={Route.to} params={{ workspace: "acme", key: parameters.projectKey ?? "MOB" }} user={sampleUser} />
    ),
    beforeEach({ msw, parameters }) {
        const overview: OverviewView = parameters.overview ?? mobileOverview
        msw.use(
            ...mockWriterDialog(),
            http.get("/api/workspaces/:slug/overview", () => HttpResponse.json(overview)),
        )
    },
})

export const Default = meta.story()

export const WorkspaceWriter = meta.story({ parameters: { overview: writtenByWorkspace } })

export const WorkspaceWriterNotYet = meta.story({
    parameters: {
        overview: { ...writtenByWorkspace, title: null, blocks: [], written_at: null, author: null },
    },
})

export const NoAgentAnywhere = meta.story({
    parameters: {
        overview: { ...mobileOverview, title: null, blocks: [], written_at: null, author: null, loop: null },
    },
})

export const UnknownProject = meta.story({ parameters: { projectKey: "NOPE" } })

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
