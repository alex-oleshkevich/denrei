import { SettingsBox, SettingsBoxSkeleton, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { CircleAlert, RefreshCw, RotateCw, Server } from "lucide-react"
import { type ProjectAccess, ProjectAccessField, type ProjectData } from "@/features/projects"
import { McpStatusLabel } from "./McpServerRow"
import { type McpServerData, serverHost } from "./mcp-data"

export type McpServerDetailProps = {
    /** Undefined while the server loads. */
    server?: McpServerData
    projects: readonly ProjectData[]
    onProjectAccessChange: (project_ids: ProjectAccess) => void
    onRefresh: () => void
    onReconnect: () => void
}

export function McpServerDetail({
    server,
    projects,
    onProjectAccessChange,
    onRefresh,
    onReconnect,
}: McpServerDetailProps) {
    if (!server) return <SettingsBoxSkeleton />

    const host = serverHost(server.url)

    return (
        <SettingsBox>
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
                control={
                    <>
                        <Button variant="outline" size="sm" onClick={onRefresh}>
                            <RefreshCw />
                            Refresh
                        </Button>
                        <Button variant="outline" size="sm" onClick={onReconnect}>
                            <RotateCw />
                            Reconnect
                        </Button>
                    </>
                }
            />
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
                            value={server.project_ids}
                            onChange={onProjectAccessChange}
                        />
                    </div>
                }
            />
            <SettingsRow
                title="Connected by"
                control={
                    <span className="wrap-anywhere text-fg-secondary text-ui">
                        {server.connected_by ?? "Not connected"}
                    </span>
                }
            />
        </SettingsBox>
    )
}
