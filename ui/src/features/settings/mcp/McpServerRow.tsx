import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { cn } from "@denrei/kit/lib/utils"
import { CheckCircle2, CircleDashed, CircleX, Server, TriangleAlert } from "lucide-react"
import { type ComponentType, memo } from "react"
import { type McpServerData, type McpServerStatus, serverHost } from "./mcp-data"

const STATUS_META: Record<
    McpServerStatus,
    { Icon: ComponentType<{ className?: string }>; label: string; iconClass: string }
> = {
    connected: { Icon: CheckCircle2, label: "Connected", iconClass: "text-hue-green-solid" },
    not_connected: { Icon: CircleDashed, label: "Not connected", iconClass: "text-fg-tertiary" },
    reconnect_needed: { Icon: TriangleAlert, label: "Reconnect needed", iconClass: "text-hue-orange-solid" },
    unreachable: { Icon: CircleX, label: "Unreachable", iconClass: "text-error" },
}

export type McpStatusLabelProps = {
    status: McpServerStatus
}

export const McpStatusLabel = memo(function McpStatusLabel({ status }: McpStatusLabelProps) {
    const { Icon, label, iconClass } = STATUS_META[status]
    return (
        <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-fg-secondary text-ui">
            <Icon aria-hidden className={cn("size-3.5 shrink-0", iconClass)} />
            <span>{label}</span>
        </span>
    )
})

export type McpServerRowProps = {
    server: Pick<McpServerData, "mcp_server_id" | "name" | "url" | "status">
    onRefresh: (mcp_server_id: string) => void
    onReconnect: (mcp_server_id: string) => void
    onRemove: (mcp_server_id: string) => void
}

export const McpServerRow = memo(function McpServerRow({
    server,
    onRefresh,
    onReconnect,
    onRemove,
}: McpServerRowProps) {
    const host = serverHost(server.url)

    return (
        <SettingsRow
            icon={<Server aria-hidden />}
            title={
                <span className="block truncate" title={server.name}>
                    {server.name}
                </span>
            }
            description={
                <span className="block truncate" title={host}>
                    {host}
                </span>
            }
            control={
                <>
                    <McpStatusLabel status={server.status} />
                    <RowMenu
                        className="@max-md/card:ml-auto"
                        label={`Actions for ${server.name}`}
                        getActions={() => [
                            { id: "refresh", label: "Refresh", onSelect: () => onRefresh(server.mcp_server_id) },
                            { id: "reconnect", label: "Reconnect", onSelect: () => onReconnect(server.mcp_server_id) },
                            {
                                id: "remove",
                                label: "Remove",
                                destructive: true,
                                onSelect: () => onRemove(server.mcp_server_id),
                            },
                        ]}
                    />
                </>
            }
        />
    )
})
