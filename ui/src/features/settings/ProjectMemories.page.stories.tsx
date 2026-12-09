import { delay, HttpResponse, http } from "msw"
import { expect, waitFor } from "storybook/test"
import { Route } from "@/routes/$workspace/settings/projects.$key_.memories"
import { sampleUser, sampleWorkspaces } from "@/test/sample-data"
import { AppAt, screen as screenParameters, settled } from "@/test/screen-story"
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
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("Postgres is the only database.")).toBeVisible()
    },
})

export const Default = meta.story()

export const Loading = meta.story({
    render: memoriesAt("loading"),
    beforeEach({ msw }) {
        msw.use(http.get(memoriesPath, () => delay("infinite")))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("heading", { name: "Agent memories" })).toBeVisible()
        await expect(context.canvas.queryByRole("textbox", { name: "Search memories" })).toBeNull()
    },
})

export const LoadError = meta.story({
    render: memoriesAt("failing"),
    beforeEach({ msw }) {
        msw.use(http.get(memoriesPath, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
    play: async (context) => {
        await settled(context)
        await waitFor(() => expect(context.canvas.getByText("Could not load memories.")).toBeVisible(), {
            timeout: 10000,
        })
        await expect(context.canvas.getByRole("button", { name: "Reload" })).toBeVisible()
    },
})

export const Empty = meta.story({
    render: memoriesAt("empty"),
    beforeEach({ msw }) {
        msw.use(http.get(memoriesPath, () => HttpResponse.json([])))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("No memories yet")).toBeVisible()
    },
})

export const UnknownProject = meta.story({
    args: { projectKey: "ZZZ" },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByText("Page not found")).toBeVisible())
    },
})

export const ThousandMemories = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(memoriesPath, () => HttpResponse.json(manyMemories)))
    },
    play: async (context) => {
        await settled(context)
        const rows = await context.canvas.findAllByText(/^Memory number \d+ about how the project works\.$/)
        await expect(rows.length).toBeLessThan(manyMemories.length)
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
