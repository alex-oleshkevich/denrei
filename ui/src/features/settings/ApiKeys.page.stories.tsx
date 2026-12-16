import { HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/settings/api-keys"
import { sampleProjects, sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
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
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const EditProjects = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.patch("/api/workspaces/acme/connections/c-cli", () => {
                return HttpResponse.json({ ...connections[0], project_ids: null })
            }),
        )
    },
})
