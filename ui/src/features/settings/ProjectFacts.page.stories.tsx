import { delay, HttpResponse, http } from "msw"
import { expect, screen, waitFor } from "storybook/test"
import { Route } from "@/routes/$workspace/settings/projects.$key_.facts"
import { sampleUser, sampleWorkspaces } from "@/test/sample-data"
import { AppAt, screen as screenParameters, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { sampleFacts } from "./facts/facts-sample"

const factsPath = "/api/workspaces/:slug/projects/:projectId/facts"

const factsAt = (slug: string) => {
    const user = {
        ...sampleUser,
        workspaces: sampleWorkspaces.slice(0, 1).map((workspace) => ({ ...workspace, slug })),
    }
    return () => <AppAt to={Route.to} params={{ workspace: slug, key: "PAY" }} user={user} />
}

const meta = preview.meta({
    title: "Pages/Settings/Project facts",
    parameters: screenParameters,
    args: { projectKey: "PAY" },
    render: ({ projectKey }) => (
        <AppAt to={Route.to} params={{ workspace: "acme", key: projectKey }} user={sampleUser} />
    ),
    beforeEach({ msw }) {
        msw.use(http.get(factsPath, () => HttpResponse.json(sampleFacts)))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("Postgres is the only database.")).toBeVisible()
    },
})

export const Default = meta.story()

export const Loading = meta.story({
    render: factsAt("loading"),
    beforeEach({ msw }) {
        msw.use(http.get(factsPath, () => delay("infinite")))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("heading", { name: "Facts" })).toBeVisible()
        await expect(context.canvas.queryByRole("textbox", { name: "Search facts" })).toBeNull()
    },
})

export const LoadError = meta.story({
    render: factsAt("failing"),
    beforeEach({ msw }) {
        msw.use(http.get(factsPath, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
    play: async (context) => {
        await settled(context)
        await waitFor(() => expect(context.canvas.getByText("Could not load facts.")).toBeVisible(), { timeout: 10000 })
        await expect(context.canvas.getByRole("button", { name: "Reload" })).toBeVisible()
    },
})

export const Empty = meta.story({
    render: factsAt("empty"),
    beforeEach({ msw }) {
        msw.use(http.get(factsPath, () => HttpResponse.json([])))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("No facts yet")).toBeVisible()
    },
})

export const UnknownProject = meta.story({
    args: { projectKey: "ZZZ" },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByText("Page not found")).toBeVisible())
    },
})

export const AddFails = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.post(factsPath, () => HttpResponse.json({ message: "The fact could not be saved." }, { status: 422 })),
        )
    },
    play: async (context) => {
        await meta.input.play?.(context)
        const { canvas, userEvent } = context
        await userEvent.click(canvas.getByRole("button", { name: "Add fact" }))
        const input = canvas.getByLabelText("New fact")
        await userEvent.type(input, "Webhooks are signed{Enter}")
        await waitFor(() => expect(screen.getByText("The fact could not be saved.")).toBeVisible())
        await expect(input).toHaveValue("Webhooks are signed")
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
