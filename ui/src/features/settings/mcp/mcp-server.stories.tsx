import { SettingsBox } from "@denrei/kit/components/app/settings/layout"
import { fn } from "storybook/test"
import { sampleMcpServers, sampleProjects } from "@/test/sample-data"
import preview from "../../../../.storybook/preview"
import { McpServerDetail, McpServerRow } from "./mcp-server"

const getActions = () => [
    { id: "refresh", label: "Refresh", onSelect: fn() },
    { id: "remove", label: "Remove MCP server", destructive: true, onSelect: fn() },
]

/** A server's row in the list, with its status, and the rows of its detail page. */
const meta = preview.meta({
    title: "Blocks/Settings/MCP server",
    component: McpServerRow,
    parameters: { layout: "padded" },
    // biome-ignore lint/a11y/useAnchorContent: the row renders the name inside the link
    args: { server: sampleMcpServers[0], link: <a href="#server" />, getActions },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <SettingsBox>
                    <Story />
                </SettingsBox>
            </div>
        ),
    ],
})

export const Statuses = meta.story({
    render: (args) => (
        <>
            {sampleMcpServers.map((server) => (
                <McpServerRow key={server.mcp_server_id} {...args} server={server} />
            ))}
        </>
    ),
})

const detailArgs = { projects: sampleProjects, onProjectAccessChange: fn(), onRefresh: fn(), onReconnect: fn() }

export const Detail = meta.story({
    render: () => <McpServerDetail {...detailArgs} server={sampleMcpServers[0]} connectedBy="Grace Hopper" />,
})

export const DetailWithError = meta.story({
    render: () => <McpServerDetail {...detailArgs} server={sampleMcpServers[2]} />,
})
