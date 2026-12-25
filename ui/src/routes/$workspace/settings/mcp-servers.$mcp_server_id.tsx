import { BlockState } from "@denrei/kit/components/app/block-state"
import { NotFoundState } from "@denrei/kit/components/app/route-states"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { SettingsBox, SettingsGroup } from "@denrei/kit/components/app/settings/layout"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { createFileRoute, Link } from "@tanstack/react-router"
import { commandActions, commandIdsOf, usePageCommandContext } from "@/commands"
import { useWorkspaceProjects } from "@/features/projects"
import { useWorkspaceMembers } from "@/features/settings"
import { McpServerTools } from "@/features/settings/mcp/McpServerTools"
import { useMcpServerDialogs } from "@/features/settings/mcp/mcp-dialogs"
import { McpServerDetail } from "@/features/settings/mcp/mcp-server"
import { useMcpServers } from "@/features/settings/mcp/mcp-servers-data"
import { SettingsDialog, useCloseToParent } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace/settings/mcp-servers/$mcp_server_id")({
    staticData: { title: "MCP server · Settings" },
    component: McpServerRoute,
})

function McpServerRoute() {
    const { workspace, mcp_server_id } = Route.useParams()
    const mcp = useMcpServers(workspace)
    const { projects } = useWorkspaceProjects(workspace)
    const members = useWorkspaceMembers(workspace)
    const close = useCloseToParent()
    const isMobile = useIsMobile()
    const { commandsFor, dialogs } = useMcpServerDialogs(mcp, close)
    const server = mcp.servers.find((candidate) => candidate.mcp_server_id === mcp_server_id)
    const commands = server && commandsFor(server)
    usePageCommandContext({ mcpServer: commands })
    if (!mcp.isLoading && !mcp.error && !server) {
        return (
            <SettingsDialog title="MCP server">
                <NotFoundState line="MCP server not found" home={<Link to="/" />} />
            </SettingsDialog>
        )
    }

    const connectedBy = members.members.find((member) => member.user_id === server?.connected_by)?.name
    const menu = server && commands && (
        <RowMenu
            label={`Actions for ${server.name}`}
            getActions={() => commandActions(commandIdsOf("mcpServer"), { mcpServer: commands })}
        />
    )

    return (
        <SettingsDialog
            title={server?.name ?? "MCP server"}
            description={server && `Agents call its tools as mcp__${server.handle}__…`}
        >
            <SettingsGroup title="Server" actions={!isMobile && menu}>
                <SettingsBox>
                    <BlockState
                        error={mcp.error}
                        errorTitle="Could not load the MCP server"
                        onRetry={mcp.onRetry}
                        isLoading={mcp.isLoading}
                        loadingLabel="Loading the MCP server"
                    >
                        {server && commands && (
                            <McpServerDetail
                                server={server}
                                projects={projects}
                                connectedBy={connectedBy}
                                onProjectAccessChange={(project_ids) => mcp.setProjectAccess(server, project_ids)}
                                onRefresh={commands.refresh}
                                onReconnect={commands.canReconnect ? commands.reconnect : undefined}
                                menu={isMobile && menu}
                            />
                        )}
                    </BlockState>
                </SettingsBox>
            </SettingsGroup>
            {server && (
                <SettingsGroup title="Tools">
                    <McpServerTools
                        allTools={server.all_tools}
                        tools={server.tools}
                        onAllToolsChange={(all_tools) => mcp.setAllTools(server, all_tools)}
                        onToolToggle={(tool_id, is_enabled) => mcp.toggleTool(server, tool_id, is_enabled)}
                    />
                </SettingsGroup>
            )}
            {dialogs}
        </SettingsDialog>
    )
}
