import { HttpResponse, http, type JsonBodyType } from "msw"
import { openOverlay } from "@/commands"
import { Route } from "@/routes/$workspace/settings/mcp-servers"
import { sampleMcpServers, sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const SERVERS_PATH = "/api/workspaces/acme/mcp-servers"

const listResponse = (body: JsonBodyType, status = 200) =>
    http.get(SERVERS_PATH, () => HttpResponse.json(body, { status }))

const meta = preview.meta({
    title: "Pages/Settings/McpServers",
    parameters: screen,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(listResponse(sampleMcpServers))
    },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const Empty = meta.story({
    beforeEach({ msw }) {
        msw.use(listResponse([]))
    },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SERVERS_PATH, () => new Promise(() => {})))
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(listResponse({ message: "Server error" }, 500))
    },
})

export const AddDialog = meta.story({
    beforeEach() {
        openOverlay("addMcpServer")
    },
})
