import { HttpResponse, http } from "msw"
import { expect, waitFor } from "storybook/test"
import { Route } from "@/routes/$workspace/settings/api-keys"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const connections = [
    {
        connection_id: "c-cli",
        user_id: sampleUser.user_id,
        name: "Laptop CLI",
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
