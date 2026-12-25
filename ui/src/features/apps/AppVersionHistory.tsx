import { BlockState } from "@denrei/kit/components/app/block-state"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { positionStyle } from "@denrei/kit/components/app/list"
import type { PersonData } from "@denrei/kit/components/app/people"
import { Pill } from "@denrei/kit/components/app/pills"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { SettingsBox, SettingsRow, SettingsTitle, SettingsToolbar } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { formatDay } from "@denrei/kit/lib/dates"
import { History, ListChecks, Pencil, Plus } from "lucide-react"
import { useCallback } from "react"
import { commandActions } from "@/commands"
import { usePageVirtualizer } from "@/lib/use-page-virtualizer"

const ROW_ESTIMATE_PX = 75

export type AppVersionData = {
    app_version_id: string
    version: string
    released_on: string
    /** The label of the release that recorded this version; null when a person set it. */
    release: string | null
    actor: PersonData
}

export type AppVersionHistoryProps = {
    name: string
    /** Newest first: the first row is the live version. */
    versions: readonly AppVersionData[]
    isLoading?: boolean
    error?: string
    onRetry?: () => void
    onRename: () => void
    onSetVersion: () => void
    onOpenDeliveryStatuses: () => void
}

export function AppVersionHistory({
    name,
    versions,
    isLoading,
    error,
    onRetry,
    onRename,
    onSetVersion,
    onOpenDeliveryStatuses,
}: AppVersionHistoryProps) {
    const isMobile = useIsMobile()
    const setLiveVersion = (
        <Button onClick={onSetVersion}>
            <Plus />
            Set live version
        </Button>
    )
    return (
        <>
            <SettingsTitle
                title={name}
                description="Version history"
                actions={
                    isMobile ? (
                        <RowMenu
                            label={`Actions for ${name}`}
                            getActions={() =>
                                commandActions(["app-delivery-statuses", "rename-app"], {
                                    app: {
                                        title: name,
                                        rename: onRename,
                                        setVersion: onSetVersion,
                                        openDeliveryStatuses: onOpenDeliveryStatuses,
                                    },
                                })
                            }
                        />
                    ) : (
                        <>
                            <Button variant="ghost" onClick={onOpenDeliveryStatuses}>
                                <ListChecks />
                                Delivery statuses
                            </Button>
                            <Button variant="ghost" onClick={onRename}>
                                <Pencil />
                                Rename
                            </Button>
                            {setLiveVersion}
                        </>
                    )
                }
            />
            {isMobile && <SettingsToolbar actions={setLiveVersion} />}
            <SettingsBox>
                <BlockState
                    error={error}
                    errorTitle="Could not load the version history"
                    onRetry={onRetry}
                    isLoading={isLoading}
                    loadingLabel="Loading the version history"
                    empty={
                        versions.length === 0 && (
                            <EmptyState
                                icon={<History />}
                                title="No version yet"
                                description="Set the version this app runs today. Each release adds its version here when it is released."
                            />
                        )
                    }
                >
                    <VersionRows versions={versions} />
                </BlockState>
            </SettingsBox>
        </>
    )
}

type VersionRowsProps = { versions: readonly AppVersionData[] }

function VersionRows({ versions }: VersionRowsProps) {
    const getItemKey = useCallback((index: number) => versions[index]?.app_version_id ?? index, [versions])
    const { virtualizer, listRef, scrollMargin } = usePageVirtualizer({
        count: versions.length,
        rowEstimatePx: ROW_ESTIMATE_PX,
        getItemKey,
    })

    return (
        <div ref={listRef} className="relative" style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((virtualItem) => {
                const row = versions[virtualItem.index]
                if (!row) return null
                const rowProps = {
                    ref: virtualizer.measureElement,
                    "data-index": virtualItem.index,
                    style: positionStyle(virtualItem.start - scrollMargin),
                    className: virtualItem.index > 0 ? "border-settings-line border-t" : undefined,
                }
                const isLive = virtualItem.index === 0
                return (
                    <SettingsRow
                        key={virtualItem.key}
                        {...rowProps}
                        title={
                            <span className="flex flex-wrap items-center gap-x-2">
                                <span className="tabular">{row.version}</span>
                                {isLive && <Pill tone="brand">Live</Pill>}
                            </span>
                        }
                        description={
                            <>
                                {row.release ? `Release ${row.release}` : "Set by hand"} · {row.actor.name}
                                {row.actor.agent && <span className="sr-only"> · agent</span>}
                            </>
                        }
                        meta={
                            <time dateTime={row.released_on} className="tabular text-fg-secondary text-ui">
                                {formatDay(row.released_on)}
                            </time>
                        }
                    />
                )
            })}
        </div>
    )
}
