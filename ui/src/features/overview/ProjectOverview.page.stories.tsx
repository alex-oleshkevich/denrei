import { HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/projects.$key.overview"
import { mockWriterDialog, sampleOverview } from "@/test/overview-samples"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const all = sampleOverview()
const inMobile = ({ project_key }: { project_key: string | null }) => project_key === "MOB"
const mobileOverview = {
    ...all,
    waiting: all.waiting.filter(inMobile),
    epics: all.epics.filter(inMobile),
    pull_requests: all.pull_requests.filter(inMobile),
    releases: all.releases.filter(inMobile),
}

const meta = preview.meta({
    title: "Pages/Overview/Project overview",
    parameters: screen,
    render: (_, { parameters }) => (
        <AppAt to={Route.to} params={{ workspace: "acme", key: parameters.projectKey ?? "MOB" }} user={sampleUser} />
    ),
    beforeEach({ msw }) {
        msw.use(
            ...mockWriterDialog(),
            http.get("/api/workspaces/:slug/overview", () => HttpResponse.json(mobileOverview)),
        )
    },
})

export const Default = meta.story()

export const UnknownProject = meta.story({ parameters: { projectKey: "NOPE" } })

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
