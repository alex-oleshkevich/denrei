import { delay, HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/settings/projects.$key_.memories"
import { sampleUser, sampleWorkspaces } from "@/test/sample-data"
import { AppAt, screen as screenParameters } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { manyMemories, sampleMemories } from "./memories/memories-sample"

const memoriesPath = "/api/workspaces/:slug/projects/:projectId/memories"

const memoriesAt = (slug: string) => {
    const user = {
        ...sampleUser,
        workspaces: sampleWorkspaces.slice(0, 1).map((workspace) => ({ ...workspace, slug })),
    }
    return () => <AppAt to={Route.to} params={{ workspace: slug, key: "PAY" }} user={user} />
}

const meta = preview.meta({
    title: "Pages/Settings/Agent memories",
    parameters: screenParameters,
    args: { projectKey: "PAY" },
    render: ({ projectKey }) => (
        <AppAt to={Route.to} params={{ workspace: "acme", key: projectKey }} user={sampleUser} />
    ),
    beforeEach({ msw }) {
        msw.use(http.get(memoriesPath, () => HttpResponse.json(sampleMemories)))
    },
})

export const Default = meta.story()

export const Loading = meta.story({
    render: memoriesAt("loading"),
    beforeEach({ msw }) {
        msw.use(http.get(memoriesPath, () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    render: memoriesAt("failing"),
    beforeEach({ msw }) {
        msw.use(http.get(memoriesPath, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})

export const Empty = meta.story({
    render: memoriesAt("empty"),
    beforeEach({ msw }) {
        msw.use(http.get(memoriesPath, () => HttpResponse.json([])))
    },
})

export const UnknownProject = meta.story({
    args: { projectKey: "ZZZ" },
})

export const ThousandMemories = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(memoriesPath, () => HttpResponse.json(manyMemories)))
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
