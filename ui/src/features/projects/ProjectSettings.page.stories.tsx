import { delay, HttpResponse, http } from "msw"
import { expect, waitFor } from "storybook/test"
import { Route } from "@/routes/$workspace_/settings/projects.$key"
import { sampleUser, sampleWorkspaces } from "@/test/sample-data"
import { AppAt, screen, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const projectAt = (key: string, slug = "acme") => {
    const user = {
        ...sampleUser,
        workspaces: sampleWorkspaces.slice(0, 1).map((workspace) => ({ ...workspace, slug })),
    }
    return () => <AppAt to={Route.to} params={{ workspace: slug, key }} user={user} />
}

const meta = preview.meta({
    title: "Pages/Projects/Project settings",
    parameters: screen,
})

export const Default = meta.story({
    render: projectAt("MOB"),
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByLabelText("Key")).toHaveValue("MOB")
        await expect(context.canvas.getByRole("heading", { name: "Mobile app" })).toBeVisible()
    },
})

export const Loading = meta.story({
    render: projectAt("MOB", "loading"),
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/loading/projects", () => delay("infinite")))
    },
    play: async (context) => {
        await settled(context)
        await expect(context.canvas.queryByLabelText("Key")).toBeNull()
        await expect(context.canvas.queryByText("Page not found")).toBeNull()
    },
})

export const LoadError = meta.story({
    render: projectAt("MOB", "failing"),
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/failing/projects", () => HttpResponse.json({}, { status: 500 })))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("Could not load projects.")).toBeVisible()
    },
})

export const NotFound = meta.story({
    render: projectAt("NOPE"),
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("Page not found")).toBeVisible()
    },
})

export const ChangingTheKeyFollowsToTheNewKey = meta.story({
    render: projectAt("MOB"),
    beforeEach({ msw }) {
        msw.use(
            http.patch("/api/workspaces/acme/projects/:project_id", () =>
                HttpResponse.json({
                    project_id: "01900000-0000-7000-8000-0000000000b2",
                    key: "MOBA",
                    name: "Mobile",
                    hue: "purple",
                }),
            ),
        )
    },
    play: async (context) => {
        await settled(context)
        let sawNotFound = false
        const watcher = new MutationObserver(() => {
            sawNotFound ||= context.canvasElement.ownerDocument.body.textContent?.includes("Page not found") ?? false
        })
        watcher.observe(context.canvasElement.ownerDocument.body, {
            childList: true,
            subtree: true,
            characterData: true,
        })

        const key = await context.canvas.findByLabelText("Key")
        await context.userEvent.clear(key)
        await context.userEvent.type(key, "MOBA")
        await context.userEvent.click(context.canvas.getByRole("button", { name: "Save" }))

        await expect(await context.canvas.findByRole("heading", { name: "Mobile" })).toBeVisible()
        await waitFor(() => expect(context.canvas.getByLabelText("Key")).toBeVisible())
        watcher.disconnect()
        await expect(sawNotFound).toBe(false)
    },
})

export const SwitchingProjectsDropsUnsavedEdits = meta.story({
    render: projectAt("MOB"),
    play: async (context) => {
        await settled(context)
        const name = await context.canvas.findByLabelText("Name")
        await context.userEvent.clear(name)
        await context.userEvent.type(name, "Unsaved name")

        await context.userEvent.click(await context.canvas.findByRole("link", { name: "Payments" }))

        await waitFor(() => expect(context.canvas.getByLabelText("Key")).toHaveValue("PAY"))
        await expect(context.canvas.getByLabelText("Name")).toHaveValue("Payments")
    },
})
