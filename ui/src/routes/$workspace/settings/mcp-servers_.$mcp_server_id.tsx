import { BlockState } from "@denrei/kit/components/app/block-state"
import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { SettingsBox, SettingsGroup, SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { commandActions, commandIdsOf, usePageCommandContext } from "@/commands"
import { useWorkspaceProjects } from "@/features/projects"
import { useWorkspaceMembers } from "@/features/settings"
import { McpServerTools } from "@/features/settings/mcp/McpServerTools"
import { useMcpServerDialogs } from "@/features/settings/mcp/mcp-dialogs"
import { McpServerDetail } from "@/features/settings/mcp/mcp-server"
import { useMcpServers } from "@/features/settings/mcp/mcp-servers-data"
import { SettingsPage } from "@/layouts/SettingsLayout"
import { useWorkspaceAccess } from "@/layouts/use-live-sync"

export const Route = createFileRoute("/$workspace/settings/mcp-servers_/$mcp_server_id")({
    staticData: { title: "MCP server · Settings" },
    component: McpServerRoute,
})

function McpServerRoute() {
    const { workspace, mcp_server_id } = Route.useParams()
    const navigate = useNavigate()
    const hasAccess = useWorkspaceAccess(workspace)
    const mcp = useMcpServers(workspace)
    const { projects } = useWorkspaceProjects(workspace)
    const members = useWorkspaceMembers(workspace)
    const { commandsFor, dialogs } = useMcpServerDialogs(
        mcp,
        () => void navigate({ to: "/$workspace/settings/mcp-servers", params: { workspace } }),
    )
    const server = mcp.servers.find((candidate) => candidate.mcp_server_id === mcp_server_id)
    const commands = server && commandsFor(server)
    usePageCommandContext({ mcpServer: commands })
    const home = <Link to="/" />

    if (!hasAccess) {
        return (
            <ErrorState
                line="You no longer have access to this workspace."
                onReload={() => location.reload()}
                home={home}
            />
        )
    }
    if (!mcp.isLoading && !mcp.error && !server) return <NotFoundState line="MCP server not found" home={home} />

    const connectedBy = members.members.find((member) => member.user_id === server?.connected_by)?.name

    return (
        <SettingsPage>
            <SettingsTitle
                title={server?.name ?? "MCP server"}
                description={server && `Agents call its tools as mcp__${server.handle}__…`}
            />
            <SettingsGroup
                title="Server"
                actions={
                    commands && (
                        <RowMenu
                            label={`Actions for ${server.name}`}
                            getActions={() => commandActions(commandIdsOf("mcpServer"), { mcpServer: commands })}
                        />
                    )
                }
            >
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
        </SettingsPage>
    )
}
