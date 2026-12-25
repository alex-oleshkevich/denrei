import { HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/settings/mcp-servers.$mcp_server_id"
import { sampleMcpServers, sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const SERVERS_PATH = "/api/workspaces/acme/mcp-servers"

const meta = preview.meta({
    title: "Pages/Settings/McpServer",
    parameters: screen,
    args: { mcpServerId: sampleMcpServers[0].mcp_server_id },
    render: ({ mcpServerId }) => (
        <AppAt to={Route.to} params={{ workspace: "acme", mcp_server_id: mcpServerId }} user={sampleUser} />
    ),
    beforeEach({ msw }) {
        msw.use(http.get(SERVERS_PATH, () => HttpResponse.json(sampleMcpServers)))
    },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const MobileUnreachable = meta.story({
    args: { mcpServerId: sampleMcpServers[2].mcp_server_id },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SERVERS_PATH, () => new Promise(() => {})))
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SERVERS_PATH, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})

export const NotFound = meta.story({
    args: { mcpServerId: "01900000-0000-7000-8000-0000000006ff" },
})
