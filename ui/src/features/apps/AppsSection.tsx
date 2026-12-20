import { EmptyState } from "@denrei/kit/components/app/chrome"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { SettingsBox, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { AppWindow, Plus } from "lucide-react"
import type { ComponentProps } from "react"
import { withContextMenu } from "@/hoc/withContextMenu"
import { formatDay } from "@/lib/dates"

export const SKELETON_ROW_IDS = ["first", "second", "third"]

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
    onNew: () => void
    onOpen: (app: AppData) => void
    onRename: (app: AppData) => void
    onSetVersion: (app: AppData) => void
}

export function AppsSection({
    apps,
    isLoading = false,
    error,
    onNew,
    onOpen,
    onRename,
    onSetVersion,
}: AppsSectionProps) {
    const newAppButton = (
        <Button onClick={onNew}>
            <Plus />
            New app
        </Button>
    )

    if (isLoading) {
        return (
            <SettingsBox>
                {SKELETON_ROW_IDS.map((row_id) => (
                    <div key={row_id} className="flex min-h-14 items-center gap-3 p-4">
                        <Skeleton className="size-4" />
                        <Skeleton className="h-4 w-40" />
                    </div>
                ))}
            </SettingsBox>
        )
    }
    if (error) {
        return (
            <p role="alert" className="py-10 text-center text-error text-ui">
                {error}
            </p>
        )
    }
    if (apps.length === 0) {
        return (
            <EmptyState
                icon={<AppWindow />}
                title="No apps yet"
                description="Add the apps this project ships to track the version each one runs."
                action={newAppButton}
            />
        )
    }

    return (
        <div className="flex flex-col">
            <div className="mb-6 flex justify-end">{newAppButton}</div>
            <SettingsBox>
                {apps.map((app) => (
                    <AppRow
                        key={app.app_id}
                        app={app}
                        onOpen={onOpen}
                        onRename={onRename}
                        onSetVersion={onSetVersion}
                    />
                ))}
            </SettingsBox>
        </div>
    )
}

type AppRowProps = Omit<ComponentProps<"div">, "title"> &
    Pick<AppsSectionProps, "onOpen" | "onRename" | "onSetVersion"> & { app: AppData }

const appActions = ({
    app,
    onRename,
    onSetVersion,
}: Pick<AppRowProps, "app" | "onRename" | "onSetVersion">): RowMenuAction[] => [
    { id: "set-version", label: "Set live version…", movesFocus: true, onSelect: () => onSetVersion(app) },
    { id: "rename", label: "Rename…", movesFocus: true, onSelect: () => onRename(app) },
]

const AppRow = withContextMenu(function AppRowView({ app, onOpen, onRename, onSetVersion, ...props }: AppRowProps) {
    return (
        <SettingsRow
            {...props}
            icon={<AppWindow />}
            title={
                <button
                    type="button"
                    onClick={() => onOpen(app)}
                    title={app.name}
                    className="block max-w-full truncate rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                    {app.name}
                </button>
            }
            description={app.live_released_on && `Released ${formatDay(app.live_released_on)}`}
            control={
                <>
                    {app.live_version ? (
                        <span
                            className="max-w-40 truncate text-fg-primary text-ui @max-md/card:max-w-24"
                            title={app.live_version}
                        >
                            {app.live_version}
                        </span>
                    ) : (
                        <span className="text-fg-tertiary text-ui">No version</span>
                    )}
                    <RowMenu
                        label={`Actions for ${app.name}`}
                        getActions={() => appActions({ app, onRename, onSetVersion })}
                    />
                </>
            }
            columns
        />
    )
}, appActions)
