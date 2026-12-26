import { BlockState } from "@denrei/kit/components/app/block-state"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ErrorState } from "@denrei/kit/components/app/route-states"
import { SettingsBox, SettingsGroup, SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { createFileRoute, Link, Outlet } from "@tanstack/react-router"
import { Plus, Server } from "lucide-react"
import { useEffect, useState } from "react"
import {
    type CommandContext,
    closeOverlay,
    commandActions,
    useDropOverlayRequest,
    useOverlayRequest,
    usePageCommandContext,
} from "@/commands"
import { AddMcpServerDialog, useMcpServerDialogs } from "@/features/settings/mcp/mcp-dialogs"
import { McpServerRow } from "@/features/settings/mcp/mcp-server"
import { type NewMcpServer, needsClient, showError, useMcpServers } from "@/features/settings/mcp/mcp-servers-data"
import { SettingsPage } from "@/layouts/SettingsLayout"
import { useWorkspaceAccess } from "@/layouts/use-live-sync"

const ROW_COMMAND_IDS = ["mcp-server-refresh", "mcp-server-reconnect", "mcp-server-change-client", "mcp-server-remove"]

export const Route = createFileRoute("/$workspace/settings/mcp-servers")({
    staticData: { title: "MCP servers · Settings" },
    component: McpServersRoute,
})

type AddState = { isSubmitting?: boolean; error?: unknown }

function McpServersRoute() {
    const { workspace } = Route.useParams()
    const hasAccess = useWorkspaceAccess(workspace)
    const mcp = useMcpServers(workspace)
    const { commandsFor, openClient, dialogs } = useMcpServerDialogs(mcp)
    const [adding, setAdding] = useState<AddState>()
    const [focusedId, setFocusedId] = useState<string>()
    const focused = mcp.servers.find((server) => server.mcp_server_id === focusedId)

    usePageCommandContext({ mcpServers: { create: () => setAdding({}) } })
    useDropOverlayRequest("addMcpServer", !hasAccess)
    const { name: overlayName } = useOverlayRequest()
    useEffect(() => {
        if (overlayName !== "addMcpServer") return
        closeOverlay()
        setAdding({})
    }, [overlayName])

    if (!hasAccess) {
        return (
            <ErrorState
                line="You no longer have access to this workspace."
                onReload={() => location.reload()}
                home={<Link to="/" />}
            />
        )
    }

    // An OAuth server signs in right after it is added; one whose provider needs a client continues in the client dialog.
    const add = async (input: NewMcpServer) => {
        setAdding({ isSubmitting: true })
        const server = await mcp.create(input).catch((error: unknown) => setAdding({ error }))
        if (!server) return
        if (input.auth_kind !== "oauth") {
            toast.add({ title: `Added ${server.name}` })
            setAdding(undefined)
            return
        }
        await mcp.connect(server).catch((error: unknown) => {
            setAdding(undefined)
            if (needsClient(error)) openClient(server)
            else showError(error)
        })
    }

    return (
        <SettingsPage>
            {focused && <FocusedServerCommands commands={commandsFor(focused)} />}
            <SettingsTitle title="MCP servers" description="Remote MCP servers whose tools agents use in sessions." />
            <SettingsGroup
                actions={
                    <Button onClick={() => setAdding({})}>
                        <Plus />
                        Add server
                    </Button>
                }
            >
                <SettingsBox>
                    <BlockState
                        error={mcp.error}
                        errorTitle="Could not load MCP servers"
                        onRetry={mcp.onRetry}
                        isLoading={mcp.isLoading}
                        loadingLabel="Loading MCP servers"
                        empty={
                            mcp.servers.length === 0 && (
                                <EmptyState
                                    icon={<Server />}
                                    title="No MCP servers"
                                    description="Add an MCP server to expose its tools to agents."
                                />
                            )
                        }
                    >
                        {mcp.servers.map((server) => (
                            <McpServerRow
                                key={server.mcp_server_id}
                                server={server}
                                link={
                                    <Link
                                        to="/$workspace/settings/mcp-servers/$mcp_server_id"
                                        params={{ workspace, mcp_server_id: server.mcp_server_id }}
                                    />
                                }
                                getActions={() => commandActions(ROW_COMMAND_IDS, { mcpServer: commandsFor(server) })}
                                onFocusChange={(isFocused) =>
                                    setFocusedId(isFocused ? server.mcp_server_id : undefined)
                                }
                            />
                        ))}
                    </BlockState>
                </SettingsBox>
            </SettingsGroup>
            {adding && <AddMcpServerDialog {...adding} onClose={() => setAdding(undefined)} onSubmit={add} />}
            {dialogs}
            <Outlet />
        </SettingsPage>
    )
}

type FocusedServerCommandsProps = { commands: CommandContext["mcpServer"] }

function FocusedServerCommands({ commands }: FocusedServerCommandsProps) {
    usePageCommandContext({ mcpServer: commands })
    return null
}
