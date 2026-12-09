import { HttpResponse, http } from "msw"
import { expect, screen as storybookScreen, waitFor } from "storybook/test"
import { Route } from "@/routes/$workspace/settings/api-keys"
import { sampleProjects, sampleUser } from "@/test/sample-data"
import { AppAt, screen, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const connections = [
    {
        connection_id: "c-cli",
        user_id: sampleUser.user_id,
        name: "Laptop CLI",
        project_ids: [sampleProjects[2]?.project_id],
        scope: "write",
        expires_at: null,
        created_at: "2026-12-01T09:00:00Z",
    },
]

const meta = preview.meta({
    title: "Pages/Settings/API keys",
    parameters: screen,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/acme/connections", () => HttpResponse.json(connections)))
    },
    play: async (context) => {
        await settled(context)
        await waitFor(() => expect(context.canvas.getByText("Laptop CLI")).toBeVisible())
    },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

let sentChange: unknown

export const EditProjects = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.patch("/api/workspaces/acme/connections/c-cli", async ({ request }) => {
                sentChange = await request.json()
                return HttpResponse.json({ ...connections[0], project_ids: null })
            }),
        )
    },
    play: async ({ canvas, userEvent }) => {
        await waitFor(() => expect(canvas.getByText(/Read and write · Payments/)).toBeVisible())
        await userEvent.click(canvas.getByRole("button", { name: "Actions for Laptop CLI" }))
        await userEvent.click(await storybookScreen.findByRole("menuitem", { name: "Edit projects" }))
        await userEvent.click(await storybookScreen.findByRole("button", { name: "Projects: Chosen projects" }))
        await userEvent.click(await storybookScreen.findByRole("option", { name: /^All projects/ }))
        await userEvent.click(storybookScreen.getByRole("button", { name: "Save" }))
        await waitFor(() => expect(sentChange).toEqual({ project_ids: null }))
    },
})
