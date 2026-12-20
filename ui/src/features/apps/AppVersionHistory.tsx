import { BlockState } from "@denrei/kit/components/app/block-state"
import { Person, type PersonData } from "@denrei/kit/components/app/people"
import { Pill } from "@denrei/kit/components/app/pills"
import { SettingsBox, SettingsGroup, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { History, Pencil, Plus } from "lucide-react"
import { formatDay } from "@/lib/dates"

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
}

export function AppVersionHistory({
    name,
    versions,
    isLoading,
    error,
    onRetry,
    onRename,
    onSetVersion,
}: AppVersionHistoryProps) {
    return (
        <SettingsGroup
            title={name}
            description="Version history"
            actions={
                <>
                    <Button variant="ghost" onClick={onRename}>
                        <Pencil />
                        Rename
                    </Button>
                    <Button onClick={onSetVersion}>
                        <Plus />
                        Set live version
                    </Button>
                </>
            }
        >
            {error || isLoading || versions.length === 0 ? (
                <BlockState
                    error={error}
                    errorTitle="Could not load the version history"
                    onRetry={onRetry}
                    isLoading={isLoading}
                    loadingLabel="Loading the version history"
                    isEmpty={versions.length === 0}
                    emptyIcon={<History />}
                    emptyTitle="No version yet"
                    emptyDescription="Set the version this app runs today. Each release adds its version here when it is released."
                />
            ) : (
                <SettingsBox>
                    {versions.map((row, index) => (
                        <SettingsRow
                            key={row.app_version_id}
                            title={
                                <span className="flex flex-wrap items-center gap-x-2">
                                    <span className="tabular">{row.version}</span>
                                    {index === 0 && <Pill tone="brand">Live</Pill>}
                                </span>
                            }
                            description={row.release ? `Release ${row.release}` : "Set by hand"}
                            control={
                                <>
                                    <time dateTime={row.released_on} className="tabular text-fg-secondary text-ui">
                                        {formatDay(row.released_on)}
                                    </time>
                                    <span className="flex w-40 items-center gap-2 @max-md/card:w-auto">
                                        <span aria-hidden>
                                            <Person person={row.actor} size={20} />
                                        </span>
                                        <span className="truncate text-fg-secondary text-ui @max-md/card:sr-only">
                                            {row.actor.name}
                                        </span>
                                    </span>
                                </>
                            }
                            columns
                        />
                    ))}
                </SettingsBox>
            )}
        </SettingsGroup>
    )
}
