import { BlockState } from "@denrei/kit/components/app/block-state"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { RowTitleLink } from "@denrei/kit/components/app/list"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { SettingsBox, SettingsGroup, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { cn } from "@denrei/kit/lib/utils"
import { Boxes, Plus } from "lucide-react"
import type { ComponentProps, ReactElement } from "react"
import { commandActions, commandIdsOf } from "@/commands"
import { withContextMenu } from "@/hoc/withContextMenu"

export type AppData = {
    app_id: string
    name: string
    live_version: string | null
    live_released_on: string | null
}

export type AppsSectionProps = {
    apps: readonly AppData[]
    isLoading?: boolean
    error?: string
    onRetry?: () => void
    onNew: () => void
    linkTo: (app: AppData) => ReactElement
    onRename: (app: AppData) => void
    onSetVersion: (app: AppData) => void
    onOpenDeliveryStatuses: (app: AppData) => void
}

export function AppsSection({
    apps,
    isLoading,
    error,
    onRetry,
    onNew,
    linkTo,
    onRename,
    onSetVersion,
    onOpenDeliveryStatuses,
}: AppsSectionProps) {
    return (
        <SettingsGroup
            actions={
                <Button onClick={onNew}>
                    <Plus />
                    New app
                </Button>
            }
        >
            <SettingsBox>
                <BlockState
                    error={error}
                    errorTitle="Could not load apps"
                    onRetry={onRetry}
                    isLoading={isLoading}
                    loadingLabel="Loading apps"
                    empty={
                        apps.length === 0 && (
                            <EmptyState
                                icon={<Boxes />}
                                title="No apps yet"
                                description="Add what this project ships, such as an iOS app or a web service, to track its live version."
                            />
                        )
                    }
                >
                    {apps.map((app) => (
                        <AppRow
                            key={app.app_id}
                            app={app}
                            linkTo={linkTo}
                            onRename={onRename}
                            onSetVersion={onSetVersion}
                            onOpenDeliveryStatuses={onOpenDeliveryStatuses}
                        />
                    ))}
                </BlockState>
            </SettingsBox>
        </SettingsGroup>
    )
}

type AppRowProps = Omit<ComponentProps<"div">, "title" | "children"> &
    Pick<AppsSectionProps, "linkTo" | "onRename" | "onSetVersion" | "onOpenDeliveryStatuses"> & { app: AppData }

const rowActions = ({ app, onRename, onSetVersion, onOpenDeliveryStatuses }: AppRowProps) =>
    commandActions(commandIdsOf("app"), {
        app: {
            title: app.name,
            rename: () => onRename(app),
            setVersion: () => onSetVersion(app),
            openDeliveryStatuses: () => onOpenDeliveryStatuses(app),
        },
    })

function AppRowView({ app, linkTo, onRename, onSetVersion, onOpenDeliveryStatuses, className, ...props }: AppRowProps) {
    return (
        <SettingsRow
            {...props}
            className={cn("relative hover:bg-band", className)}
            title={<RowTitleLink link={linkTo(app)}>{app.name}</RowTitleLink>}
            description={app.live_version ? `Live ${app.live_version}` : "No version"}
            control={
                <RowMenu
                    className="relative z-[1]"
                    label={`Actions for ${app.name}`}
                    getActions={() => rowActions({ app, linkTo, onRename, onSetVersion, onOpenDeliveryStatuses })}
                />
            }
            columns
        />
    )
}

const AppRow = withContextMenu(AppRowView, rowActions)
