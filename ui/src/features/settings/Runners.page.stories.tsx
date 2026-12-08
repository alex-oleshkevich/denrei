import { HttpResponse, http, type JsonBodyType } from "msw"
import { expect, waitFor, within } from "storybook/test"
import { Route } from "@/routes/$workspace/settings/runners"
import { sampleRunners, sampleUser } from "@/test/sample-data"
import { AppAt, screen, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const listResponse = (body: JsonBodyType, status = 200) =>
    http.get("/api/workspaces/acme/runners", () => HttpResponse.json(body, { status }))

const meta = preview.meta({
    title: "Pages/Settings/Runners",
    parameters: screen,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(listResponse(sampleRunners))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("ci-box-3")).toBeVisible()
    },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const Empty = meta.story({
    beforeEach({ msw }) {
        msw.use(listResponse([]))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("No runners yet")).toBeVisible()
    },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/acme/runners", () => new Promise(() => {})))
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("heading", { name: "Runners" })).toBeVisible()
        await expect(canvas.queryByText("ci-box-3")).toBeNull()
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(listResponse({ message: "Server error" }, 500))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("alert")).toHaveTextContent("Could not load runners")
    },
})

export const DeleteDialog = meta.story({
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Actions for ci-box-3" }))
        await context.userEvent.click(await within(document.body).findByRole("menuitem", { name: "Delete" }))
        const dialog = await within(document.body).findByRole("alertdialog")
        await waitFor(() => expect(dialog).toBeVisible())
    },
})
