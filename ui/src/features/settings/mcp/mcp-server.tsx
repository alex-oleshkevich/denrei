import { RowTitleLink } from "@denrei/kit/components/app/list"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { cn } from "@denrei/kit/lib/utils"
import {
    CheckCircle2,
    CircleAlert,
    CircleDashed,
    CircleX,
    RefreshCw,
    RotateCw,
    Server,
    TriangleAlert,
} from "lucide-react"
import { type ComponentType, type ReactElement, type ReactNode, useState } from "react"
import { OVERLAY_SELECTOR } from "@/commands"
import { type ProjectAccess, ProjectAccessField, type ProjectData } from "@/features/projects"
import type { McpServer, McpServerStatus } from "./mcp-servers-data"

const serverHost = (url: string) => (URL.canParse(url) ? new URL(url).host : url)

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

export function McpStatusLabel({ status }: McpStatusLabelProps) {
    const { Icon, label, iconClass } = STATUS_META[status]
    return (
        <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-fg-secondary text-ui">
            <Icon aria-hidden className={cn("size-3.5 shrink-0", iconClass)} />
            <span>{label}</span>
        </span>
    )
}

export type McpServerRowProps = {
    server: McpServer
    link: ReactElement
    getActions: () => readonly RowMenuAction[]
    /** Tells when focus enters or leaves the row, so its commands act on it. */
    onFocusChange?: (isFocused: boolean) => void
}

export function McpServerRow({ server, link, getActions, onFocusChange }: McpServerRowProps) {
    const host = serverHost(server.url)

    return (
        <SettingsRow
            className="relative transition-colors duration-150 hover:bg-band hover:duration-0"
            onFocus={() => onFocusChange?.(true)}
            onBlur={(event) => {
                // Focus that moves into a menu, dialog or ⌘K still acts on this row.
                const next = event.relatedTarget as Element | null
                if (!event.currentTarget.contains(next) && !next?.closest(OVERLAY_SELECTOR)) onFocusChange?.(false)
            }}
            icon={<Server aria-hidden />}
            title={
                <RowTitleLink link={link} className="block truncate text-fg-primary">
                    <span title={server.name}>{server.name}</span>
                </RowTitleLink>
            }
            description={
                <span className="block truncate" title={host}>
                    {host}
                </span>
            }
            meta={<McpStatusLabel status={server.status} />}
            menu={<RowMenu className="relative" label={`Actions for ${server.name}`} getActions={getActions} />}
        />
    )
}

export type McpServerDetailProps = {
    server: McpServer
    projects: readonly ProjectData[]
    /** The name of the member who connected it, when one did. */
    connectedBy?: string
    onProjectAccessChange: (project_ids: ProjectAccess) => void
    onRefresh: () => void
    /** A server without auth does not reconnect; leave it out to hide the button. */
    onReconnect?: () => void
    /** The "···" menu on phones: it holds Refresh, so only a needed Reconnect stays a button. */
    menu?: ReactNode
}

/** The server's rows, for a SettingsBox. */
export function McpServerDetail({
    server,
    projects,
    connectedBy,
    onProjectAccessChange,
    onRefresh,
    onReconnect,
    menu,
}: McpServerDetailProps) {
    // An empty choice is not saved: it stays here with the field's hint until a project is picked.
    const [isChoiceEmpty, setChoiceEmpty] = useState(false)
    const host = serverHost(server.url)

    return (
        <>
            <SettingsRow
                icon={<Server aria-hidden />}
                title={
                    <span className="block truncate" title={server.name}>
                        {server.name}
                    </span>
                }
                description={
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="truncate" title={host}>
                            {host}
                        </span>
                        <McpStatusLabel status={server.status} />
                    </span>
                }
                menu={menu}
                control={
                    !menu && (
                        <>
                            <Button variant="outline" size="sm" onClick={onRefresh}>
                                <RefreshCw />
                                Refresh
                            </Button>
                            {onReconnect && (
                                <Button variant="outline" size="sm" onClick={onReconnect}>
                                    <RotateCw />
                                    Reconnect
                                </Button>
                            )}
                        </>
                    )
                }
            />
            {menu && onReconnect && server.status !== "connected" && (
                <div className="px-4 pb-4">
                    <Button variant="outline" className="w-full" onClick={onReconnect}>
                        <RotateCw />
                        Reconnect
                    </Button>
                </div>
            )}
            {server.last_error && (
                <SettingsRow
                    role="alert"
                    icon={<CircleAlert aria-hidden className="text-error" />}
                    title={<span className="text-error">Last error</span>}
                    description={<span className="wrap-anywhere text-error">{server.last_error}</span>}
                />
            )}
            <SettingsRow
                title="Available in"
                control={
                    <div className="w-full @md/card:w-64">
                        <ProjectAccessField
                            projects={projects}
                            value={isChoiceEmpty ? [] : server.project_ids}
                            onChange={(project_ids) => {
                                setChoiceEmpty(project_ids?.length === 0)
                                if (project_ids?.length !== 0) onProjectAccessChange(project_ids)
                            }}
                        />
                    </div>
                }
            />
            {connectedBy && (
                <SettingsRow
                    title="Connected by"
                    control={<span className="wrap-anywhere text-fg-secondary text-ui">{connectedBy}</span>}
                />
            )}
        </>
    )
}
